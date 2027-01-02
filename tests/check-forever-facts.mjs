import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {WuxianRecipeCache} from '../server/wuxian-recipes.mjs'
import {withForeverRecipe} from '../server/forever-recipe-result.mjs'
import {vendorFacts} from '../server/live-tools.mjs'
import {guardForever} from '../server/forever-content.mjs'

const now = 1800000000
const capture = data => ({eventTime: now - 10, data})
function fixture() {
  const calls = []
  const cache = new WuxianRecipeCache(null, async (url, req) => {
    const {id} = JSON.parse(req.body).params.arguments
    calls.push(id)
    const text = (id === 'quest:801' ? ['# Fixture quest', '| 任务 ID | 801 |', '| 等级 | 31（22 级可接） |',
      '| 目标 | Client objective |', '## 需要', '- [Material ×3](https://wuxianwow.com/item/73)',
      '## 交任务（临时）', '- Untrusted NPC'] : ['# Client helm', '| 物品 ID | 900 |',
      '| 装等 | 41 |', '| 需要等级 | 25 |', '| 售价 | 2银 3铜 |', '| 来源类型 | 专业制造 |',
      '## 掉落（临时）', '- Untrusted boss']).concat('---', '- 来源：国服客户端 1.60.1.99999').join('\n')
    return Response.json({jsonrpc:'2.0', id:1, result:{content:[{type:'text', text}]}})
  }, () => now * 1000)
  const db = {gear:{items:{900:['Catalog helm',2,60,21,4,1,'Head','任务奖励|Catalog quest',801]}},
    quests:{801:{n:'Catalog title',l:50,rl:44,o:'Catalog objective'}}, items:{}, npcs:{}, objects:{}}
  const sections = {equip:capture({items:[[1,700,{itemLevel:31,name:'My helm'}]]}),
    skills:capture({skills:[]}), prices:capture({prices:[{id:900, name:'Observed helm', bind:2, vendor:27}]})}
  const input = assembleState({region:'US',characters:[{id:'owner',job:'MAGE',level:60,questieCompleted:[]}],
    auctionItems:{vendor:{900:[100,500,1]}}}, {currentCharacter:'owner', characters:{owner:{sections}}}, db)
  const run = async (name, args, offline = false) => (await withForeverRecipe(callTool,
    offline ? null : request => cache.resolve(request), name, args, input, now)).structuredContent
  return {run, input, calls, sections}
}

test('catalog availability never verifies a Classic requirement, even in a confirmed instance', () => {
  assert.equal(guardForever({instance:'Barrow Deeps', origin:'classic-addon-data',forever_verified:false}).forever_verified,false)
})
test('observed binding, prices and item names outrank static tables', async () => {
  const {input, run} = fixture()
  const {sell,bind} = vendorFacts(input.live.characters.owner,null,input.snapshot)[900]
  assert.deepEqual([sell,bind],[27,2])
  const result = await run('inventory_lookup',{item:900},true)
  assert.equal(result.name,'Observed helm')
  assert.match(result.catalogNote,/unverified for Forever/)
  const fish = await run('inventory_lookup',{item:787},true)
  assert.match(fish.nameSource,/Wowhead Classic.*unverified for Forever/)
})
test('exact item client facts override catalog gear metadata without replacing the in-game name', async () => {
  const {run, calls} = fixture()
  const item = await run('inventory_lookup',{item:900})
  assert.equal(item.name,'Observed helm')
  assert.equal(item.sourceKind,'crafted')
  assert.equal(item.foreverItem.itemLevel,41)
  assert.equal(item.foreverItem.source.url,'https://wuxianwow.com/item/900')
  assert.doesNotMatch(JSON.stringify(item),/Untrusted|Catalog quest/)
  const gear = await run('gear_upgrades',{slot:'head'})
  const upgrade = gear.slots[0].upgrades[0]
  assert.deepEqual([upgrade.itemLevel,upgrade.gain,upgrade.requiredLevel,upgrade.sourceKind],[41,10,25,'crafted'])
  assert.equal(upgrade.clientSource.url,'https://wuxianwow.com/item/900')
  assert.equal(upgrade.quest,undefined)
  assert.equal(calls.filter(id => id === 'item:900').length,1)
})
test('quest lookup uses client requirements while live objectives and state win over both catalogs', async () => {
  const {run,input} = fixture()
  const args = {quest:'801',lang:'en'}
  const out = await run('quest_chain',args)
  assert.equal(out.next[0]?.objective,'Client objective')
  assert.equal(out.next[0]?.requirements[0].qty,3)
  assert.equal(out.next[0].minLevel,22)
  assert.doesNotMatch(JSON.stringify(out),/Untrusted/)
  input.snapshot.characters[0].questieCompleted.push(801)
  input.live.characters.owner.sections.quests = capture({quests:[{id:801,title:'Live title',level:30,objectiveSummary:'Observed objective'}]})
  const current = await run('quest_chain',args)
  assert.deepEqual([current.next[0].name,current.next[0].state,current.next[0].objective],['Live title','in_log','Observed objective'])
})
test('a quest known only by its client facts has unknown prerequisites, never a finished chain', async () => {
  const {run,input} = fixture()
  for (const quests of [{}, {5:{n:'Another quest',l:10}}]) {
    input.db.quests = quests
    const out = await run('quest_chain',{quest:'801',lang:'en'})
    assert.deepEqual([out.doneCount,out.stepCount,out.steps[0].state],[null,null,'unknown'])
    assert.match(out.steps[0].note,/prerequisites are not in the quest data/)
    assert.deepEqual([out.next[0].minLevel,out.next[0].objective,out.next[0].origin],[22,'Client objective',undefined])
  }
})
test('without a quest database a place question lists the quests of that place from the log with their levels', async () => {
  const {run,input} = fixture()
  input.db.quests = {}
  input.live.characters.owner.sections.quests = capture({quests:[{id:5,title:'Far away',level:12,zone:'Westfall'},
    {id:801,title:'Live title',level:30,zone:'Scarlet Monastery'}]})
  const out = await run('quest_chain',{quest:'Scarlet Monastery quests',lang:'en'})
  assert.equal(out.status,'unknown')
  assert.match(out.reason,/Questie/)
  assert.deepEqual(out.activeQuests.map(q => [q.quest,q.level,q.minLevel,q.zone]),[[801,30,22,'Scarlet Monastery']])
  const all = await run('quest_chain',{quest:'Nothing like it',lang:'en'})
  assert.deepEqual(all.activeQuests.map(q => q.quest),[5,801])
})
