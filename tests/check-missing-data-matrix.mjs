import assert from 'node:assert/strict'
import {test} from 'node:test'
import {projectLive} from '../server/live-schema.mjs'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {resolveTool, tools} from '../server/tool-query.mjs'
import {withForeverRecipe} from '../server/forever-recipe-result.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'
import {WuxianRecipeCache} from '../server/wuxian-recipes.mjs'
import {fixture} from './eval/fixture.mjs'

// Every view, for every way a player's data can be incomplete. Each state declares the true cause. An answer must name
// that cause, must not contradict what the server holds, and must not hide it behind filler text.
const now = 1796900000, at = now - 60, HOUR = 3600
const AUCTIONATOR = 'Auctionator.API.v1.GetAuctionPriceByItemID'
const id = 'f00dcafe-warrior'
const iso = t => new Date(t * 1000).toISOString()
const sec = (data, t = at) => ({eventTime: t, observedAt: t, source: 'general.log', data})
const SKILLS = [['Alchemy', 171, 60, 75], ['Herbalism', 182, 70, 75], ['Cooking', 185, 40, 75], ['First Aid', 129, 45, 75], ['Leatherworking', 165, 80, 150]]
const skillRows = rows => sec({skills: rows.map(([name, skillLine, rank, max]) => ({name, rank, max, kind: 'profession', skillLine}))})

function base({faction = 'Alliance', level = 22, version = '0.4.78', auctionator = true, region = 'US', skills = SKILLS} = {}) {
  const horde = faction === 'Horde'
  const c = {sections: {
    player: sec({class: 'WARRIOR', race: horde ? 'Orc' : 'Human', faction, level, xp: 1000, xpMax: 20000, zone: horde ? 'The Barrens' : 'Westfall', money: 52340}),
    bags: sec({money: 52340, items: [[2447, 12], [765, 8], [118, 3]]}), equip: sec({items: [[5, 2300], [16, 2488]]}), stats: sec({healthMax: 700}),
    skills: skillRows(skills), quests: sec({count: 1, quests: [{id: 12, title: 'Fixture Quest', complete: false, level: 12, objectives: []}]}),
    rep: sec({factions: [{id: 72, name: 'Stormwind', value: 3200, standing: 5, min: 3000, max: 9000}]}), meta: sec({bindLocation: 'Fixture Inn', currencies: []}),
    talents: sec({active: 1, unspent: 0, groups: [{group: 1, trees: []}]}), spellbook: sec({tabs: []}), actionbars: sec({slots: []}), pvp: sec({rank: 0, rankProgress: 0}),
  }, recipes: {}, events: [], unavailable: {}, client: sec({version, caps: {[AUCTIONATOR]: auctionator}}, now - 1800)}
  const char = {id, level, job: 'WARRIOR', race: horde ? 'Orc' : 'Human', faction, market: 'm', copper: 52340, equipment: [], questieCompleted: null, bags: {}, context: {saved_at: {}}}
  const snapshot = {version: 1, generation: now - 1500, region, savedUTC: {'f00dcafe-ForeverLink': iso(now - 1500)}, characters: [char], markets: {},
    auctionItems: {vendor: {}, itemNames: {2447: 'Peacebloom', 765: 'Silverleaf', 118: 'Minor Healing Potion'}, itemNamesZh: {2447: '宁神花', 765: '银叶草', 118: '初级治疗药水'}}, knowledge: {}}
  const live = {version: 1, updatedAt: now, region, currentCharacter: id, heartbeat: {at: now, gameRunning: true}, characters: {[id]: c}}
  return {live, snapshot, c, char, db: {...fixture(now, false).db, gear: undefined, quests: {}, items: {}}, more: {}, lang: 'en'}
}
const lot = (item, price, units) => [item, price, units, 5, price, [[price, units]]]
const scan = (t = at, market = 'faction') => sec({at: t, market, items: [lot(2447, 80, 50), lot(765, 60, 60), lot(118, 900, 20), lot(9201, 5000, 30), lot(9202, 90_000, 4)]}, t)
const learned = sec({profession: 'Alchemy', skillLine: 171, rank: 60, max: 75, recipes: [{id: 2330, name: 'Minor Healing Potion', item: 118, min: 1, max: 1, mats: [[2447, 1], [765, 1]]}]})
const change = (edit, options) => () => { const s = base(options); edit(s); return s }
const empty = s => { s.live = s.snapshot = s.db = null }

const states = {
  never: change(empty),
  armory: change(s => {
    empty(s)
    s.more = {armoryOnly: true, armory: {status: 'known', as_of: iso(now - HOUR), link: {region: 'US'}, url: 'https://example.test/x', data: {level: 60, class: 'Hunter', race: 'Night Elf', faction: 'Alliance',
      guild: null, gear: [{slot: 'head', id: 100, name: 'Hood'}], stats: [], hitFromGear: null, talents: [], professions: [{name: 'Alchemy', skill: 210, max: 225}]}}}
  }),
  helperNoAddon: change(s => { s.snapshot = null; s.live = {version: 1, updatedAt: now, currentCharacter: null, heartbeat: {at: now, gameRunning: true}, characters: {}} }),
  justInstalled: change(() => {}),
  noAuctionator: change(() => {}, {auctionator: false}),
  oldAddon: change(() => {}, {version: '0.4.60'}),
  scanNoRecipes: change(s => { s.c.sections.ahScan = scan() }),
  recipesNoScan: change(s => { s.c.recipes = {Alchemy: learned} }),
  recipesAndScan: change(s => { s.c.recipes = {Alchemy: learned}; s.c.sections.ahScan = scan() }),
  neutralScan: change(s => { s.c.recipes = {Alchemy: learned}; s.c.sections.ahScanNeutral = scan(at, 'neutral') }),
  staleScan: change(s => { s.c.sections.ahScan = scan(now - 60 * HOUR) }),
  scanLost: change(s => { s.c.sections.readFailures = sec({rows: [{kind: 'scan', reason: 'closed', at: now - 300}]}) }),
  meterOff: change(s => { s.c.sections.ownfights = sec({v: 1, status: 'unavailable', reason: 'disabled'}) }),
  meterEmpty: change(s => { s.c.sections.ownfights = sec({v: 1, fights: []}) }),
  meterUnticked: change(s => { s.c.sections.ownfights = sec({v: 1, fights: [], meter: {available: 1, setting: 0}}) }),
  gearReading: change(s => { s.c.sections.ahScan = scan(); s.c.sections.gearReading = sec({at, state: 'reading'}) }),
  ledgerEmpty: change(s => {
    s.snapshot.savedUTC['f00dcafe-Journalator'] = iso(now - 1500)
    s.char.context = {saved_at: {ledger: iso(now - 1500)}, ledger: {entries: [], observed_from: null, other_entries: 0}}
  }),
  questieTotal: change(s => { s.char.questieCompleted = [12, 13, 14] }),
  gameQuests: change(s => { s.db = null; s.c.sections.completedQuests = sec({base: 1796800000, ids: [2, 3, 5, 6]}) }),
  offline: change(s => {
    const t = now - 25 * HOUR
    for (const row of [...Object.values(s.c.sections), s.c.client]) row.eventTime = row.observedAt = t
    Object.assign(s.live, {updatedAt: t, heartbeat: {at: t, gameRunning: true}})
    s.gone = true
  }),
  noProfession: change(() => {}, {level: 8, skills: []}),
  horde: change(() => {}, {faction: 'Horde'}),
  cn: change(s => { s.lang = 'zh' }, {region: 'CN'}),
}
function input(state, edit) {
  const s = states[state]()
  edit?.(s)
  const out = {...assembleState(s.snapshot, s.live && projectLive(structuredClone(s.live)), s.db, s.more), farm: null, combat: null, raid: null, news: null,
    referencePrices: region(s) === 'US' ? {region: 'US', doc: {region: 'US', updatedAt: iso(now - HOUR), items: {118: [900, 900, 900, 0.3, 40], 9201: [5000, 5000, 5000, 0.3, 30]}}, load: async (key, items) => Object.fromEntries(items.flatMap(item => sold[item]
      ? [[item, JSON.stringify([Math.floor(now / 86400) - 6, ...Array(7).fill(sold[item]).flat()])]] : []))} : null}
  if (s.gone) out.live.helperGone = true
  return {input: out, s}
}
// Regional history: price and units sold a day.
const sold = {118: [900, 40], 9201: [5000, 30], 2447: [80, 50], 765: [60, 50]}
const region = s => s.snapshot?.region ?? 'US'
const asks = tools.flatMap(tool => (tool.inputSchema.properties.view?.enum ?? []).map(view => [tool.name, {view,
  ...(['price', 'history', 'inventory'].includes(view) ? {item: 'Silverleaf'} : {}), ...(view === 'chain' ? {quest: '12'} : {})}]))
const read = (state, tool, args = {}, lang = states[state]().lang) => callTool(resolveTool(tool, args), {lang, ...args}, input(state).input, now).structuredContent
const said = out => [out.reason, out.why, out.upgradeReason].filter(Boolean).join(' ')
const ids = out => out.playerSteps?.procedures?.map(row => row.id) ?? []

const filler = /^(No recorded source timestamp|No supporting observation for this field|See reason\.?)$/
const scanned = s => s.c && s.live?.characters?.[id]?.sections.ahScan
const optional = /^(Needs the )?(Questie|Syndicator|Bagnon|Journalator|Auctionator|DungeonsForever|Attune|Nova)/

test('no view hides its cause, contradicts held data or asks for something the player already has', () => {
  const found = new Set()
  for (const state of Object.keys(states)) for (const lang of ['en', 'zh']) for (const [tool, args] of asks) {
    const {input: data, s} = input(state), label = `${state} ${tool}/${args.view}`
    let result
    try { result = callTool(resolveTool(tool, args), {lang, ...args}, data, now) } catch (error) {
      if (!/character|armory/i.test(error.message)) throw error
      continue
    }
    const out = result.structuredContent, text = JSON.stringify(out), top = said(out)
    const fail = what => found.add(`${label}: ${what}`)
    if (out.why && filler.test(out.why)) fail('filler why: ' + out.why)
    if (out.status === 'unknown' && !top) fail('unknown without a reason')
    if (scanned(s) && /No (full )?scan [^."]*has (arrived|reached)[^."]*\./.test(top) && !/neutral/.test(top) && !/item stats/.test(top)) fail('denies a scan that arrived')
    for (const [, version] of text.matchAll(/(?:need|needs|ForeverLink|addon)[^."]{0,40}0\.4\.(\d+) or later/g)) {
      if (s.live?.characters?.[id]?.client.data.version === '0.4.78' && Number(version) <= 78) fail('asks for a version that is loaded: 0.4.' + version)
    }
    if (state === 'noProfession' && /Open each profession window/.test(text)) fail('windows for a character without professions')
    if ((state === 'never' || state === 'helperNoAddon') && optional.test(top)) fail('blames an optional addon: ' + top.slice(0, 60))
    if (state === 'armory' && ids(out).length && ids(out)[0] !== 'helper_install') fail('first step is ' + ids(out)[0])
    if (/update the (ForeverLink )?helper|\bterminal\b/i.test(text)) fail('helper update or terminal')
    if (Buffer.byteLength(JSON.stringify(result)) + 1024 > 48 * 1024) fail('over 48 KB')
  }
  assert.deepEqual([...found], [])
})

test('each state names its own cause where the assistant looks first', () => {
  const rows = [
    ['neutralScan', 'economy', {view: 'craft'}, /neutral[^.]*scan[^.]*arrived/i],
    ['neutralScan', 'equipment', {view: 'value'}, /neutral[^.]*scan[^.]*arrived/i],
    ['scanNoRecipes', 'equipment', {view: 'value'}, /arrived with prices[^.]*item stats did not/i],
    ['justInstalled', 'equipment', {view: 'value'}, /No full (auction )?scan/i],
    ['scanLost', 'equipment', {view: 'value'}, /was not kept/],
    ['noProfession', 'economy', {view: 'craft'}, /no profession on this character/i],
    ['noProfession', 'professions', {view: 'recipes'}, /no profession on this character/i],
    ['justInstalled', 'economy', {view: 'craft'}, /Open the Alchemy/],
    ['meterOff', 'combat', {view: 'encounters'}, /damage meter is not available: disabled/],
    ['meterEmpty', 'combat', {view: 'encounters'}, /damage meter holds no boss fight/],
    ['meterUnticked', 'combat', {view: 'encounters'}, /Enable Damage Meter is not ticked/],
    ['gearReading', 'equipment', {view: 'value'}, /arrived with prices[^.]*\. The addon was still reading its item stats/],
    ['ledgerEmpty', 'economy', {view: 'income'}, /save[^.]*was read at 20/],
    ['never', 'journal', {view: 'quests'}, /No character data has arrived/],
    ['never', 'economy', {view: 'price', item: 'Silverleaf'}, /No character data has arrived/],
    ['helperNoAddon', 'economy', {view: 'wealth'}, /No character data has arrived/],
    ['armory', 'character', {view: 'talents'}, /ForeverLink addon and desktop helper/],
  ]
  const wrong = rows.flatMap(([state, tool, args, cause]) => {
    const out = read(state, tool, args), text = said(out) + ' ' + JSON.stringify([out.recipes?.reason, out.damageMeterNote, out.legacy?.reason, out.ledger])
    return cause.test(text) ? [] : [`${state} ${tool}/${args.view}: ${text.slice(0, 160)}`]
  })
  assert.deepEqual(wrong, [])
})

test('two causes that cannot be told apart are both named', () => {
  for (const args of [{view: 'encounters'}, {view: 'encounters', encounter: 'ordinary'}]) {
    const text = JSON.stringify(read('justInstalled', 'combat', args))
    assert.match(text, /has not reported whether the (game’s )?damage meter is on/)
    assert.match(text, /no fight has finished/)
  }
  assert.ok(ids(read('justInstalled', 'combat', {view: 'encounters', encounter: 'ordinary'})).includes('mob_fight'))
  assert.doesNotMatch(JSON.stringify(read('justInstalled', 'character', {view: 'pvp'})), /or later records/)
})

test('a character without professions gets no recipe step', () => {
  for (const [tool, view] of [['economy', 'craft'], ['professions', 'recipes']]) {
    const out = read('noProfession', tool, {view})
    assert.ok(!ids(out).includes('recipes'), tool)
    assert.match(JSON.stringify(out), /profession trainer/)
  }
})

test('a total of completed quests never points to a list of names that cannot be built', () => {
  for (const state of ['questieTotal', 'gameQuests']) {
    const {completedQuests} = read(state, 'journal', {view: 'quests'})
    assert.ok(completedQuests.count > 0)
    assert.equal(completedQuests.names.status, 'unknown')
    assert.match(completedQuests.names.why, /quest IDs/)
  }
  assert.ok(ids(read('gameQuests', 'journal', {view: 'quests'})).includes('install'))
})

test('counts are null when no recipe was evaluated', () => {
  for (const state of ['justInstalled', 'scanNoRecipes', 'noProfession']) {
    const {counts} = read(state, 'economy', {view: 'craft'})
    assert.deepEqual([counts.recipes, counts.profitableBuyingAll, counts.vendorFlips], [0, null, null], state)
  }
})

test('Armory professions are a dated rank, and the card uses the Armory character', () => {
  const {skills} = read('armory', 'professions', {view: 'recipes'})
  assert.equal(skills.status, 'known')
  const [row] = skills.list
  assert.deepEqual([row.name, row.rank, row.max, row.rank_source, row.rank_as_of], ['Alchemy', 210, 225, 'Armory', iso(now - HOUR)])
  assert.doesNotMatch(JSON.stringify(read('armory', 'economy', {view: 'craft'})), /companion\.log/)
  const card = callTool('summary', {lang: 'en'}, input('armory').input, now, {renderCard: true}).structuredContent
  assert.equal(card.level, 60)
  assert.equal(card.class, 'Hunter')
})

// The public recipe source, with made-up recipes. Bands and pages use its published layout.
const recipes = {9101: {from: 1, to: 40, product: 118, qty: 2, mats: [[2447, 1], [765, 1]]}, 9102: {from: 40, to: 60, product: 9201, mats: [[2447, 2]], learn: 45},
  9103: {from: 55, to: 70, product: 9202, mats: [[765, 1]]}, 9104: {from: 60, to: 80, product: 9203, mats: [[765, 3]]}, 9105: {from: 90, to: 120, product: 9204, mats: [[765, 3]]}}
const lines = {'炼金术': 171, '制皮': 165, '急救': 129, '烹饪': 185, '锻造': 164}
function source({fail, kv} = {}) {
  const calls = [], offset = name => Object.keys(lines).indexOf(name) * 1000
  const fetcher = async (url, request) => {
    if (fail) { calls.push('failed'); return new Response(null, {status: fail}) }
    if (request.body) {
      const {name, arguments: params} = JSON.parse(request.body).params
      calls.push(`${name}:${params.profession}:${Object.keys(params)}`)
      const plan = Object.entries(recipes).map(([key, r]) => ({band: `${r.from}–${r.to}`, recipe_id: Number(key) + offset(params.profession), name: '测试配方' + key, colour: '橙色', learn: '训练师',
        materials_per_craft: r.mats.map(([item_id, count]) => ({item_id, name: '测试材料', count}))}))
      return Response.json({jsonrpc: '2.0', id: 1, result: {content: [{type: 'text', text: JSON.stringify({outcome: 'ok', id: lines[params.profession], name: params.profession, plan})}]}})
    }
    const key = Number(url.match(/\/recipe\/(\d+)\.md$/)?.[1])
    calls.push('page:' + key)
    const line = Object.entries(lines).find(([name]) => recipes[key - offset(name)]), r = recipes[key - offset(line[0])]
    return new Response([`# 测试配方${key}`, `| 专业 | [${line[0]}](https://wuxianwow.com/profession/${line[1]}) |`, `| 配方 ID | ${key} |`, `| 法术 ID | ${key + 100_000} |`,
      `| 学习需求（橙） | ${r.learn ?? '客户端未填'} |`, '| 技能区间 | 55 变黄 · 75 变绿 · 95 变灰 |', '## 材料',
      ...r.mats.map(([item, count]) => `- [测试材料](https://wuxianwow.com/item/${item}) · ×${count}`), '## 产出',
      `- [测试成品](https://wuxianwow.com/item/${r.product})${r.qty ? ` · ×${r.qty}` : ''}`, '---', '- 来源：国服客户端 1.60.1.99999'].join('\n'))
  }
  const cache = new WuxianRecipeCache(kv, fetcher, () => now * 1000)
  return {calls, load: request => cache.resolve(request)}
}
async function craft(state, {args = {}, fetched = source(), edit, market = async () => []} = {}) {
  const {input: data, s} = input(state, edit), given = {lang: s.lang, ...args}
  const saved = data.armory && {link: data.armory.link, result: data.armory}
  const base = callTool('craft_plan', given, data, now).structuredContent
  const first = await withForeverRecipe(callTool, fetched.load, 'craft_plan', given, data, now, {})
  const result = await withPublicMarket(first, 'craft_plan', given, data, saved, market, now * 1000)
  assert.ok(Buffer.byteLength(JSON.stringify(result)) + 1024 <= 48 * 1024, 'over 48 KB')
  assert.deepEqual(JSON.parse(result.content[0].text), JSON.parse(JSON.stringify(result.structuredContent)))
  return {base, out: result.structuredContent, calls: fetched.calls}
}
const allRows = block => [...block.ranked, ...block.notRanked]

test('a known rank without recipes gets possible crafts, apart from what the character learned', async () => {
  const {base, out} = await craft('scanNoRecipes', {args: {profession: 'Alchemy'}})
  const block = out.possibleCrafts
  assert.equal(block.status, 'not_confirmed_learned')
  assert.deepEqual(block.professions.map(row => [row.profession, row.rank]), [['Alchemy', 60]])
  const rows = allRows(block)
  assert.deepEqual(rows.map(row => row.product.item).sort(), [118, 9201, 9202, 9203], 'skill 90 is out of reach at 60')
  const healing = rows.find(row => row.product.item === 118)
  assert.equal(healing.learnLevel, 'not listed')
  assert.equal(healing.makes, 2)
  assert.deepEqual(healing.reagents.map(row => [row.item, row.count]), [[2447, 1], [765, 1]])
  assert.equal(rows.find(row => row.product.item === 9201).learnLevel, 45)
  assert.match(block.credit, /wuxianwow\.com/)
  assert.ok(rows.every(row => /^https:\/\/wuxianwow\.com\/recipe\/\d+$/.test(row.link)))
  // What the character itself has is untouched.
  assert.deepEqual([out.plans, out.counts, out.status], [base.plans, base.counts, 'unknown'])
  assert.deepEqual(out.sellRecommendations.makeList.rows, [])
  assert.ok(ids(out).includes('recipes'))
})

test('possible crafts rank by sales, and a region rate is called a best case', async () => {
  const {out: {possibleCrafts: block}} = await craft('scanNoRecipes', {args: {profession: 'Alchemy'}})
  assert.deepEqual(block.ranked.map(row => row.product.item), [9201, 118])
  // 90,000 copper a unit with nobody known to buy it stays out of the ranking.
  const luxury = block.notRanked.find(row => row.product.item === 9202)
  assert.equal(luxury.notRankedBecause, 'no_sales_evidence')
  assert.ok(!('profitPerDay' in luxury))
  for (const row of block.ranked) {
    assert.ok(row.unitsPerDay > 0)
    assert.equal(row.salesEvidence, 'region_best_case')
  }
  assert.match(block.salesNote, /best case, not a measurement/)
})

test('sales counted at a house are told apart from the rate of the whole region', async () => {
  const at = (now - HOUR) * 1000, quote = [900, 900, 920, 60, 12, 2, false]
  const house = {house: 'faction', region: 'us', selection: 'detected from your scan', mapping: 'reported', label: 'faction', observedAt: at, fetchedAt: at, complete: true,
    current: {118: quote}, history: {118: {hourly: [3, 2, 1, 0].map(h => [at - h * HOUR * 1000, ...quote]), daily: []}}}
  const {out: {possibleCrafts: block}} = await craft('scanNoRecipes', {args: {profession: 'Alchemy'}, market: async () => [{...house}]})
  const evidence = Object.fromEntries(block.ranked.map(row => [row.product.item, row.salesEvidence]))
  assert.equal(evidence[118], 'estimated_from_listings')
  assert.equal(evidence[9201], 'region_best_case')
  assert.ok(block.ranked.every(row => row.unitsPerDay > 0))
})

test('the source learns only the profession, within the request limit', async () => {
  const at60 = await craft('scanNoRecipes'), at200 = await craft('scanNoRecipes', {edit: s => { s.c.sections.skills = skillRows(SKILLS.map(([name, line]) => [name, line, 200, 225])) }})
  assert.deepEqual(at60.calls, at200.calls)
  assert.ok(at60.calls.length <= 10, String(at60.calls.length))
  assert.ok(at60.calls.every(call => /^(profession_guide:[^:]+:profession,section|page:\d+)$/.test(call)))
  assert.deepEqual(at60.out.possibleCrafts.professions.map(row => row.profession), ['Alchemy', 'Leatherworking'])
  assert.deepEqual(at60.out.possibleCrafts.notLookedUp, ['Cooking', 'First Aid'])
  // Pages are shared, so the next question reads only what is still missing.
  const kv = new Map(), shared = {get: key => kv.get(key), put: (key, value) => kv.set(key, value), delete: key => kv.delete(key), list: () => kv}
  await craft('scanNoRecipes', {args: {profession: 'Alchemy'}, fetched: source({kv: shared})})
  assert.deepEqual((await craft('horde', {args: {profession: 'Alchemy'}, fetched: source({kv: shared})})).calls, [])
})

test('a failed source or a used-up budget leaves the answer whole and says so', async () => {
  const kv = new Map([['budget', {day: Math.floor((now * 1000 + 8 * HOUR * 1000) / 86_400_000), count: 300}]])
  const full = {get: key => kv.get(key), put: (key, value) => kv.set(key, value), delete: key => kv.delete(key), list: () => kv}
  for (const [fetched, reason] of [[source({fail: 503}), 'request_failed'], [source({kv: full}), 'daily_limit']]) {
    const {base, out} = await craft('scanNoRecipes', {args: {profession: 'Alchemy'}, fetched})
    assert.deepEqual([out.possibleCrafts.status, out.possibleCrafts.reason], ['unavailable', reason])
    assert.equal(typeof out.possibleCrafts.why, 'string')
    assert.equal(out.reason, base.reason)
    assert.ok(ids(out).includes('recipes'))
  }
})

test('in China one read of the house prices both answers, and a listing is not a sale', async () => {
  const asked = [], quote = median => ({min: median, median, quantity: 50, listings: 5, observedAt: now * 1000 - 1000, fetchedAt: now * 1000, snapshot: 'fixture'})
  const market = async request => {
    asked.push(request)
    return [{house: 'faction', region: 'cn', selection: 'detected from your scan', label: 'fixture', observedAt: now * 1000 - 1000, fetchedAt: now * 1000, snapshot: 'fixture',
      current: {118: quote(900), 2447: quote(80), 765: quote(60)}}]
  }
  const {out: {possibleCrafts: block}, calls} = await craft('cn', {args: {profession: '炼金术'}, market})
  assert.equal(asked.length, 1)
  assert.ok(asked[0].items.includes(118) && asked[0].items.length <= 16)
  assert.ok(calls.length + asked[0].requestLimit <= 10)
  assert.deepEqual(block.ranked, [])
  const row = block.notRanked.find(row => row.product.item === 118)
  assert.deepEqual([row.listing.medianCopper, row.listing.reagentsMedianCopper, row.notRankedBecause], [900, 140, 'no_sales_evidence'])
  assert.match(block.note, /不是已确认学会/)
})

test('possible crafts come only where a rank is known and recipes are missing', async () => {
  for (const state of ['noProfession', 'recipesAndScan', 'never']) {
    const {out, calls} = await craft(state)
    assert.equal(out.possibleCrafts, undefined, state)
    assert.deepEqual(calls, [], state)
  }
  assert.equal((await craft('justInstalled', {args: {profession: 'Blacksmithing'}})).out.possibleCrafts, undefined, 'not learned')
  const {out} = await craft('armory')
  assert.deepEqual(out.possibleCrafts.professions.map(row => [row.profession, row.rank, row.rank_source, row.rank_as_of]), [['Alchemy', 210, 'Armory', iso(now - HOUR)]])
  assert.equal(ids(out)[0], 'helper_install')
  const cn = await craft('cn')
  assert.equal(cn.out.possibleCrafts.status, 'not_confirmed_learned')
  assert.ok(cn.calls.length <= 7, 'three reads stay free for CN prices')
})
