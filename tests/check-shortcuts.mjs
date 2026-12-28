import assert from 'node:assert/strict'
import {test} from 'node:test'
import demo from '../demo/worker.mjs'
import {resolveTool} from '../server/tool-query.mjs'

// Simulate the MCP wire only. A client name cannot tell us what its UI or model will do.
async function rpc(method, params, client = 'Fixture') {
  const response = await demo.fetch(new Request('https://fixture.example/mcp', {
    method: 'POST', headers: {'User-Agent': client},
    body: JSON.stringify({jsonrpc: '2.0', id: '\0'.repeat(128), method, params}),
  }), {DEMO_MODE: '1'})
  assert.equal(response.status, 200)
  const body = await response.text()
  assert.ok(Buffer.byteLength(body) <= 48 * 1024, method)
  return JSON.parse(body)
}

async function read(name, args, client) {
  const {error, result} = await rpc('tools/call', {name, arguments: args}, client)
  assert.equal(error, undefined, error?.message)
  const {followUp} = result.structuredContent
  assert.ok(followUp, name + '/' + args.view)
  assert.ok(Buffer.byteLength(JSON.stringify(followUp)) < 1536)
  assert.deepEqual(JSON.parse(result.content[0].text).followUp, followUp)
  const {endWith, guide, how} = followUp
  const resolved = resolveTool(name, args)
  // The character overview is where a new player learns what to ask, so it lists all five scenarios.
  assert.ok(['summary', 'whoami'].includes(resolved) ? endWith.length === 5 : endWith.length === 2 || endWith.length === 3)
  assert.equal(new Set(endWith.map(label => label.slice(3))).size, endWith.length)
  endWith.forEach((label, i) => assert.ok(label.startsWith((i + 1) + '. ') && label.length > 3))
  const entry = ['summary', 'whoami', 'craft_plan', 'next_steps', 'official_news'].includes(resolved) ||
    name === 'character_card'
  const scenario = ['craft_plan', 'vendor_flips', 'my_combat', 'raid_combat', 'gear_upgrades', 'next_steps', 'raid_ready', 'farm_report',
    'dungeon_log', 'talents', 'pvp_status', 'summary', 'whoami'].includes(resolved)
  assert.deepEqual(Object.keys(followUp).sort(), ['endWith', entry && 'guide', scenario && 'how'].filter(Boolean), name + '/' + args.view)
  if (scenario) assert.ok(Buffer.byteLength(how) < 500, 'a playbook must fit in 499 UTF-8 bytes')
  if (entry) {
    assert.match(guide, /digit/i)
    assert.ok(Buffer.byteLength(guide) < 640, 'entry guide must fit in 639 UTF-8 bytes')
  }
  return result.structuredContent
}

test('the four client identities get the same response guidance without advertising prompts', async () => {
  let first
  for (const client of ['ChatGPT', 'Claude', 'Gemini', 'Doubao']) {
    const {result} = await rpc('initialize', {protocolVersion: '2025-11-25', clientInfo: {name: client, version: 'fixture'}}, client)
    assert.deepEqual(result.capabilities, {tools: {}, resources: {}})
    assert.equal((await rpc('prompts/list', {}, client)).error.code, -32601)
    assert.equal((await rpc('prompts/get', {name: 'market'}, client)).error.code, -32601)
    const {card, followUp} = await read('character_card', {view: 'overview'}, client)
    assert.ok(card)
    assert.equal(card.followUp, undefined)
    first ??= followUp
    assert.deepEqual(followUp, first)
  }
})

test('whole-message shortcuts point to real views and keep market research in evidence order', async () => {
  const {followUp: {guide, how}} = await read('economy', {view: 'craft'})
  assert.match(guide, /end with the endWith menu, numbered.*lone digit.*last menu/i)
  assert.match(guide, /whole message.*choice.*once/i)
  for (const [aliases, tool, view, resolved] of [
    ['卖什么|市场|market|sell', 'economy', 'craft', 'craft_plan'],
    ['倒卖|flip', 'economy', 'flips', 'vendor_flips'],
    ['提升|improve', 'equipment', 'upgrades', 'gear_upgrades'],
    ['wipe', 'combat', 'group', 'raid_combat'],
    ['今天做什么|today', 'journal', 'next', 'next_steps'],
    ['角色|me', 'character_card', 'overview', 'summary'],
    ['团本|raid', 'character_card', 'raid', 'raid_ready'],
  ]) {
    assert.ok(guide.includes(aliases + ' → ' + tool + ' ' + JSON.stringify({view})), aliases)
    assert.equal(resolveTool(tool, {view}), resolved)
  }
  assert.ok(guide.includes('复盘|灭团|review → combat {"view":"encounters","limit":5}'))
  assert.equal(resolveTool('combat', {view: 'encounters'}), 'my_combat')
  assert.equal(resolveTool('journal', {view: 'news'}), 'official_news')
  assert.match(guide, /craft.*no filters/i)
  assert.match(how, /journal \{"view":"news"\}.*Blizzard.*community web search.*if available/i)
  assert.match(how, /no player data/i)
  assert.match(how, /capitalPlan only.*whole crafts.*WoW Forever community/i)
  assert.doesNotMatch(how, /stable picks|opportunities/i)
  const cn = (await read('economy', {view: 'craft', lang: 'zh'})).followUp.how
  assert.match(cn, /capitalPlan.*暴雪公告.*社区.*不得发送玩家数据/)
  assert.match(how, /source.*as_of.*missing/i)
  const news = await read('journal', {view: 'news'})
  assert.equal(news.followUp.guide, guide)
})

test('localized choices survive aliases and pagination without replacing the quest chain next field', async () => {
  const menus = new Set()
  for (const [name, view, alias] of [
    ['character_card', 'overview', 'summary'], ['character_card', 'raid', 'raid_ready'],
    ['journal', 'next', 'next_steps'], ['economy', 'craft', 'craft_plan'],
  ]) {
    const en = await read(name, {view, lang: 'en'})
    const zh = await read(name, {view, lang: 'zh'})
    assert.ok(en.followUp.endWith.every(s => /[a-z]/i.test(s)))
    assert.ok(zh.followUp.endWith.every(s => /\p{Script=Han}/u.test(s)))
    const legacy = await read(alias, {lang: 'zh'})
    assert.deepEqual(legacy.followUp.endWith, zh.followUp.endWith)
    if (name !== 'character_card' || view !== 'raid') assert.equal(legacy.followUp.guide, zh.followUp.guide)
    menus.add(en.followUp.endWith.join())
  }
  assert.equal(menus.size, 4)
  await read('whoami', {})
  await read('official_news', {})
  const chain = await read('journal', {view: 'chain', quest: '5121'})
  assert.ok(Array.isArray(chain.next))
  assert.notDeepEqual(chain.next, chain.followUp.endWith)
  await read('journal', {view: 'quests'})
  await read('economy', {view: 'craft', offset: 1})
  await read('character', {view: 'detail', section: 'bags', offset: 24})
})

test('all full read views offer choices while small single-fact lookups keep their byte budgets', async () => {
  const {result: {tools}} = await rpc('tools/list')
  for (const tool of tools.filter(t => t.annotations.readOnlyHint)) {
    for (const view of tool.inputSchema.properties.view.enum) {
      if (view === 'inventory') continue
      const args = {view}
      if (view === 'chain') args.quest = '5121'
      if (view === 'price' || view === 'history') args.item = '16000'
      await read(tool.name, args)
    }
  }
  for (const [name, args] of [
    ['character', {view: 'detail', section: 'stats', stat: 'rangedCrit'}],
    ['economy', {view: 'wealth', focus: 'cash'}], ['readiness', {view: 'raid', focus: 'hit'}],
    ['economy', {view: 'craft', focus: 'cost', item: '16000'}], ['economy', {view: 'inventory', item: '16000'}],
  ]) {
    const {result} = await rpc('tools/call', {name, arguments: args})
    assert.equal(result.structuredContent.followUp, undefined)
    assert.equal(JSON.parse(result.content[0].text).followUp, undefined)
  }
})
