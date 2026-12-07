import { liveTools, liveToolNames, liveQuery, defaultCharacter, characterState } from './live-tools.mjs'
import { questTools, questToolNames, questChain } from './quest-tools.mjs'
import { gearTools, gearToolNames, gearUpgrades, upgradePerGold } from './gear-tools.mjs'
import { contextTools, contextToolNames, contextQuery } from './context-tools.mjs'
import { farmTool, farmReport } from './farm-tools.mjs'
import { companionNames, companionQuery, companionTools } from './companion-tools.mjs'
const MAX_LIVE_BYTES=4<<20
const liveStub=env=>env.LIVE.get(env.LIVE.idFromName('owner'))
const isRecord=d=>d!==null&&typeof d==='object'&&!Array.isArray(d)
const validMarket=d=>isRecord(d.scans)&&isRecord(d.priceHistory)&&Object.values(d.scans).every(sections=>
 isRecord(sections)&&Object.entries(sections).every(([key,sec])=>
  (key==='ahScan'||key==='ahScanNeutral')&&isRecord(sec)&&isRecord(sec.data)))
const snapshotTools=['summary','character','price'].map(name=>({
 name,description:{summary:'Cached US characters and source file times',character:'Cached gear, bags and Questie IDs with observed stats, equipment, pet, buffs and character metadata when available.',price:'Last observed minimum in copper, not live or sold. Use item ID or gr:id:suffix.'}[name],
 inputSchema:{type:'object',properties:name==='summary'?{}:{id:{type:'string'},...(name==='price'?{item:{type:'string'}}:{includeLoadout:{type:'boolean',description:'Include action slots, spellbook, and macro bodies with named targets and other private lines removed.'}})},required:name==='summary'?[]:name==='price'?['id','item']:['id'],additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}
}))
const catalog=[...snapshotTools,...liveTools,...questTools,...gearTools,...contextTools,farmTool,...companionTools]
const tools=catalog.map(t=>({...t,description:t.description+' See whoami for sources and freshness.'}))
export function query(d,name,a={}){
 if(name==='summary')return {savedUTC:d.savedUTC,characters:d.characters.map(({id,job,level,copper,market,questieCompleted})=>({id,job,level,copper,market,questCount:questieCompleted?.length??null}))}
 const c=d.characters.find(x=>x.id===a.id)
 if(!c)throw Error('Unknown character')
 if(name==='character')return c
 if(name==='price'&&/^(gr:)?[0-9:]+$/.test(a.item)){
  const p=d.markets[c.market]?.[a.item];return p?{...p,kind:'lowest',house:'house-unknown'}:{status:'unknown'}
 }
 throw Error('Invalid query')
}
export default {async fetch(req,env){
 const path=new URL(req.url).pathname
 const market=path==='/live/market'
 const write=(path==='/snapshot'||path==='/live'||market||path==='/questdb')&&req.method==='PUT'
 const key=write?env.WRITE_TOKEN:env.READ_TOKEN
 if(!key||key.length<32||env.WRITE_TOKEN===env.READ_TOKEN||req.headers.get('Authorization')!=='Bearer '+key)return new Response(null,{status:401})
 if(write&&(path==='/live'||market)){
  const body=await req.arrayBuffer()
  if(body.byteLength>MAX_LIVE_BYTES)return new Response(null,{status:413})
  const text=new TextDecoder().decode(body)
  let d;try{d=JSON.parse(text)}catch{return new Response(null,{status:400})}
  if(d?.version!==1||!(market?validMarket(d):isRecord(d.characters))||!env.LIVE)return new Response(null,{status:400})
  await liveStub(env).put(d,market);return new Response(null,{status:204})
 }
 if(write&&path==='/questdb'){
  const text=await req.text()
  if(text.length>(8<<20))return new Response(null,{status:413})
  let d;try{d=JSON.parse(text)}catch{return new Response(null,{status:400})}
  if(typeof d?.quests!=='object'||typeof d.npcs!=='object')return new Response(null,{status:400})
  // Gear data rides along but is stored apart, so quest_chain calls do not parse it.
  if(d.gear&&typeof d.gear.items==='object')await env.DATA.put('gear',JSON.stringify(d.gear))
  delete d.gear
  await env.DATA.put('questdb',JSON.stringify(d));return new Response(null,{status:204})
 }
 if(write){const d=await req.json();if(!Array.isArray(d.characters)||!d.markets)return new Response(null,{status:400});await env.DATA.put('latest',JSON.stringify(d));return new Response(null,{status:204})}
 return handleMcp(req,env)
}}
export async function handleMcp(req,env){
 const path=new URL(req.url).pathname
 if(path!=='/mcp'||req.method!=='POST')return new Response(null,{status:405,headers:{Allow:'POST'}})
 let m;try{m=await req.json()}catch{return new Response(null,{status:400})}
 if(m.id===undefined)return new Response(null,{status:202})
 const reply=x=>Response.json({jsonrpc:'2.0',id:m.id,...x},{headers:{'Cache-Control':'no-store'}})
 let result={}
 if(m.method==='initialize')result={protocolVersion:['2025-03-26','2025-06-18','2025-11-25'].includes(m.params?.protocolVersion)?m.params.protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'forever-us',version:'0.5.0'},instructions:'Call whoami for the owner, source freshness and tool guide.'}
 else if(m.method==='tools/list')result={tools}
 else if(m.method==='tools/call'){
 try{const d=await env.DATA.get('latest','json'),name=m.params?.name,args=m.params?.arguments||{}
 if(companionNames.has(name)){
  const owner=d?.characters?.find(c=>c.context)?.id
  const stub=env.LIVE?liveStub(env):null
  const needsCatalog=name==='whoami'||name==='raid_ready'
  const [live,history,histories,db,gear]=await Promise.all([
   stub?stub.get(needsCatalog):null,stub&&name==='my_combat'?stub.getCombat(owner):null,
   stub&&name==='whoami'?stub.historyStatus(owner):null,
   needsCatalog?env.DATA.get('questdb','json'):null,needsCatalog?env.DATA.get('gear','json'):null,
  ])
  const out=companionQuery(d,live,name,args,Date.now()/1000,{
   owner:owner??history?.id,encounters:history?.encounters??[],histories,db,gear,tools:catalog
  })
  result={content:[{type:'text',text:JSON.stringify(out)}],structuredContent:out}
 }else if(name==='farm_report'){
  const owner=d?.characters?.find(c=>c.context)?.id
  const [live,history,qdb,gear]=await Promise.all([
   env.LIVE?liveStub(env).get():null,env.LIVE?liveStub(env).getFarm(owner):null,
   env.DATA.get('questdb','json'),env.DATA.get('gear','json')
  ])
  const now=Date.now()/1000
  const id=owner??history?.id
  const out=farmReport(d,live,history?.events??[],args,now,id,qdb)
  const upgrades=id?upgradePerGold(gear,qdb,d,live,{id,lang:args.lang},now,id):null
  out.upgrade_per_gold=upgrades?.upgrades?.length?{status:'available'}:
   {status:upgrades?.status??'unknown',reason:upgrades?.reason??'No owner data for auction upgrades.'}
  result={content:[{type:'text',text:JSON.stringify(out)}],structuredContent:out}
 }else if(name==='character'){
  const live=env.LIVE?await liveStub(env).get(false):null
  const cached=d?.characters?.find(c=>c.id===args.id)
  const state=characterState(live,args.id,Date.now()/1000,args.includeLoadout===true)
  if(!cached&&!state)throw Error('Unknown character')
  const out={...(cached??{id:args.id}),...(state?{live:state}:{})}
  result={content:[{type:'text',text:JSON.stringify(out)}]}
 }else if(contextToolNames.has(name)){
  const needsQuests=name==='reputation_plan'||name==='next_steps'
  const [live,qdb,gear]=await Promise.all([
   env.LIVE?liveStub(env).get(name==='net_worth'||needsQuests):null,
   needsQuests?env.DATA.get('questdb','json'):null,
   name==='next_steps'?env.DATA.get('gear','json'):null
  ])
  const out=contextQuery(d,live,name,args,Date.now()/1000,qdb,gear)
  result={content:[{type:'text',text:JSON.stringify(out)}],structuredContent:out}
 }else if(gearToolNames.has(name)){
  const [live,gear,qdb]=await Promise.all([
   env.LIVE?liveStub(env).get(name==='upgrade_per_gold'):null,env.DATA.get('gear','json'),env.DATA.get('questdb','json')
  ])
  const run=name==='upgrade_per_gold'?upgradePerGold:gearUpgrades
  const out=run(gear,qdb,d,live,args,Date.now()/1000,defaultCharacter(live,d))
  result={content:[{type:'text',text:JSON.stringify(out)}],structuredContent:out}
 }else if(questToolNames.has(name)){
  const live=env.LIVE?await liveStub(env).get(false):null
  const out=questChain(await env.DATA.get('questdb','json'),d,live,args,Date.now()/1000,defaultCharacter(live,d))
  result={content:[{type:'text',text:JSON.stringify(out)}],structuredContent:out}
 }else if(liveToolNames.has(name)){
  const live=env.LIVE?await liveStub(env).get():null
  const qdb=name==='quests'&&args.lang!=='en'?await env.DATA.get('questdb','json'):null
  const out=liveQuery(d,live,name,args,Date.now()/1000,qdb)
  result={content:[{type:'text',text:JSON.stringify(out)}],structuredContent:out}
 }else{
  if(!d)throw Error('No snapshot')
  result={content:[{type:'text',text:JSON.stringify(query(d,name,args))}]}
 }}
 catch{return reply({error:{code:-32602,message:'Check snapshot, character and arguments'}})}
 }else if(m.method!=='ping')return reply({error:{code:-32601,message:'Unknown method'}})
 return reply({result})
}
