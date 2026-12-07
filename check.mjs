import w,{query} from './worker.mjs'
import {tools} from './tool-query.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {fixture} from './tests/eval/fixture.mjs'
import {guardForever} from './forever-content.mjs'
const d=process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2])) : fixture().snapshot
const e={READ_TOKEN:'r'.repeat(32),WRITE_TOKEN:'w'.repeat(32),DATA:{put:(_,v)=>e.v=v,get:()=>JSON.parse(e.v)}}
const call=(token,body,put=false)=>w.fetch(new Request('https://example.org/'+(put?'snapshot':'mcp'),{method:put?'PUT':'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)}),e)
assert.equal((await call('',{})).status,401)
assert.equal((await call(e.READ_TOKEN,d,true)).status,401)
assert.equal((await call(e.WRITE_TOKEN,d,true)).status,204)
const rpc=async(method,params)=> (await (await call(e.READ_TOKEN,{id:1,method,params})).json()).result
assert.ok((await rpc('initialize')).capabilities.tools)
const listed = new Set((await rpc("tools/list")).tools.map(t => t.name))
assert.deepEqual(listed, new Set(tools.map(t => t.name)))
const strip = v => Array.isArray(v) ? v.map(strip) : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).filter(([k]) => !['src', 'as_of', 'why', 'evidence', 'origin', 'forever_verified'].includes(k)).map(([k, x]) => [k, strip(x)])) : v
const c=d.characters.find(c=>Object.keys(d.markets[c.market]||{}).length),item=Object.keys(d.markets[c.market])[0]
for(const name of ['summary','character','price']){
 const args={id:c.id,item}
 assert.deepEqual(strip(JSON.parse((await rpc('tools/call',{name,arguments:args})).content[0].text)),strip(JSON.parse(JSON.stringify(guardForever(query(d,name,args))))))
}
console.log('snapshot queries passed', {characters: d.characters.length, markets: Object.keys(d.markets).length})
