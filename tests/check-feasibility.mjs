// One set of things a player cannot do, fed to every view that recommends or ranks an action. A new view belongs in
// `views` below. A new kind of impossible action belongs in the roster and in server/feasibility.mjs.
import assert from 'node:assert/strict'
import {readdirSync, readFileSync} from 'node:fs'
import {test} from 'node:test'
import {craftShopping} from '../server/craft-shopping.mjs'
import {craftLimit} from '../server/feasibility.mjs'
import {eveningPlan} from '../server/evening-plan.mjs'
import {withForeverRecipe} from '../server/forever-recipe-result.mjs'
import {upgradePerGold} from '../server/gear-tools.mjs'
import {auctionCost, liveQuery, vendorFacts} from '../server/live-tools.mjs'
import {assembleState, callTool} from '../server/mcp-core.mjs'

const now = Date.parse('2026-12-20T12:00:00Z') / 1000, day = Math.floor(now / 86400)
const capture = (data, at = now - 90) => ({source: 'fixture', eventTime: at, data})
const lot = (item, price, units = 200, depth = [[price, units]]) => [item, price, depth[0][1], units, price, depth]
const history = price => [800, 600, 400, 200].map((n, i) => [day - 3 + i, price, price, n])
const recipe = (id, item, mats) => ({id, name: 'Recipe ' + id, item, min: 1, max: 1, mats})

const TRANSMUTE = 17187
const GOOD = 101, COOLDOWN = 102, TOOL = 6219, PICKUP = 103, QUEST = 104, UNPRICED = 105, THIN = 106, FROM_COOLDOWN = 107, FORMER = 108
const roster = [recipe(900, GOOD, [[201, 3]]), recipe(TRANSMUTE, COOLDOWN, [[201, 1]]), recipe(901, TOOL, [[201, 1]]),
  recipe(902, PICKUP, [[201, 1]]), recipe(903, QUEST, [[201, 1]]), recipe(904, UNPRICED, [[299, 1]]),
  recipe(905, THIN, [[202, 1]]), recipe(906, FROM_COOLDOWN, [[COOLDOWN, 5]])]
// Every product looks very profitable at a glance: made for a few copper, listed for 10 silver or more.
function world({recipes = roster, timer, copper} = {}) {
  const products = [...roster.map(r => r.item), FORMER]
  const vendor = {...Object.fromEntries(products.map(item => [item, [0, null, 0]])), 201: [1, 10, 0],
    [PICKUP]: [0, null, 1], [QUEST]: [0, null, 4], [FORMER]: [900, null, 0]}
  const snapshot = {region: 'US', characters: [{id: 'x', faction: 'Alliance', level: 60, copper, context: {}}], auctionItems: {vendor, itemNames: {}}}
  const live = {currentCharacter: 'x', priceHistory: {x: Object.fromEntries([['faction', 1000], ['neutral', 2500]].map(([house, price]) =>
      [house, Object.fromEntries(products.map(item => [item, history(price)]))]))},
    characters: {x: {sections: {bags: capture({items: []}), bank: capture({items: []}),
      skills: capture({skills: [{name: 'Alchemy', skillLine: 171, rank: 20, max: 75, kind: 'profession'}]}),
      ahScan: capture({market: 'faction', at: now - 120, items: [...products.map(item => lot(item, 1000)), lot(202, 1, 41, [[1, 1], [900, 20], [5000, 20]])]}),
      ahScanNeutral: capture({market: 'neutral', at: now - 120, items: products.map(item => lot(item, 2500))}),
      ...(timer == null ? {} : {craftCooldowns: capture({complete: true, sequence: 1, rows: [{spell: TRANSMUTE, profession: 'Alchemy', remainingSeconds: timer}]})})},
    recipes: {Alchemy: capture({profession: 'Alchemy', skillLine: 171, rank: 20, max: 75, colors: 'o'.repeat(recipes.length), recipes}, now - 1200),
      Tailoring: capture({profession: 'Tailoring', skillLine: 197, rank: 20, max: 75, recipes: [recipe(907, FORMER, [[201, 1]])]}, now - 5000)}}}}
  return {snapshot, live}
}
const read = (f, name, args = {}) => liveQuery(f.snapshot, f.live, name, {lang: 'en', ...args}, now)
const craft = (f, args) => read(f, 'craft_plan', args).plans
const level = (f, goal = 40) => callTool('craft_plan', {profession: 'Alchemy', recipe: 'leveling ' + goal, lang: 'en'}, assembleState(f.snapshot, f.live), now).structuredContent

// Each view reduced to [item, units a day or in the batch, unit profit if stated] of what it tells the player to make, buy or sell.
const views = {
  'craft plans': f => craft(f).filter(p => p.profitPerDayCopper > 0 && p.verdict !== 'wait_for_cooldown')
    .map(p => {
      const unit = p.dailyLimit?.profitPerUnitCopper ?? p.profitPerUnitCopper
      return [p.product.item, p.profitPerDayCopper / unit, unit]
    }),
  'craft plans by vendor price': f => craft(f, {sort: 'vendor'}).filter(p => p.copper?.vendorProfitBuyingAll > 0).map(p => [p.product.item, p.quantity]),
  'sell report': f => {
    const {items, stable, opportunities} = read(f, 'craft_plan').sellRecommendations
    return [...items.filter(r => r.action !== 'verify' && r.action !== 'avoid' && r.source === 'craft').map(r => [r.item, r.liquidity.salesPerDay]),
      ...[...stable, ...opportunities].map(r => [r.item, r.evidence.turnoverPerDay])]
  },
  'sell board': f => read(f, 'craft_plan').sellRecommendations.board.rows.filter(row => row[9] > 0).map(row => [row[0], row[9]]),
  'craft and vendor flips': f => (read(f, 'vendor_flips').craftAndVendor ?? []).map(p => [recipeItem(p.recipe), 1]),
  'cross-house flips': f => (read(f, 'vendor_flips').crossHouse ?? []).map(row => [row.item, row.unitsToBuy]),
  leveling: f => level(f).leveling.steps.map(step => [recipeItem('Recipe ' + step.recipeId), step.crafts]),
}
const recipeItem = name => [...roster, recipe(907, FORMER)].find(r => r.name === name).item

test('no view recommends what the character cannot repeat, trade, price or make', () => {
  const f = world({copper: 10_000_000})
  const seen = Object.fromEntries(Object.entries(views).map(([name, view]) => [name, view(f)]))
  for (const [name, rows] of Object.entries(seen)) for (const [item, units, profit] of rows) {
    const about = `${name}: ${item} x ${units}`
    if (name !== 'leveling' && !name.includes('vendor')) assert.ok(![PICKUP, QUEST].includes(item), about + ' cannot be sold to players')
    if (!name.startsWith('cross')) {
      assert.notEqual(item, FORMER, about + ' belongs to a dropped profession')
      assert.notEqual(item, UNPRICED, about + ' has no known cost')
      if (item === COOLDOWN) assert.ok(units <= 1, about + ' is more than one craft per cooldown')
      // One unit costs 1c and the next ones 900c, so more than one cannot earn 949 each.
      if (item === THIN && units > 1 && profit) assert.ok(profit < 500, about + ' relies on one cheap unit')
    }
    if (name === 'leveling') assert.ok(![TOOL, COOLDOWN].includes(item), about + ' is made once')
  }
  // The checks must not empty the views they guard.
  for (const name of ['craft plans', 'sell report', 'sell board', 'cross-house flips', 'leveling']) assert.ok(seen[name].length, name + ' found nothing')
  // Binding does not matter for a skill point: the cheapest repeatable recipe wins.
  assert.deepEqual(seen.leveling, [[PICKUP, 20]])
})

test('leveling names the recipes it leaves out, and says so when nothing else is left', () => {
  const {leveling} = level(world())
  assert.deepEqual(leveling.notRepeatable.map(r => [r.recipeId, r.reason]), [[TRANSMUTE, 'cooldown'], [901, 'one_off_tool']])
  const only = level(world({recipes: roster.slice(1, 3)})).leveling
  assert.equal(only.status, 'route_incomplete')
  assert.equal(only.notRepeatable.length, 2)
  assert.deepEqual(only.steps, [])
})

test('a transmute is planned at most once per cooldown and never while it cools', () => {
  const [unseen] = craft(world(), {item: COOLDOWN, quantity: 20})
  assert.equal(unseen.cooldown.status, 'unknown')
  assert.match(unseen.cooldown.why, /unknown/)
  assert.ok(unseen.warnings.some(w => w.code === 'cooldown_limits_quantity'))
  assert.equal(unseen.verdict, 'wait_for_cooldown')
  assert.equal(unseen.profitPerDayCopper, Math.round(unseen.profitPerUnitCopper * unseen.cooldown.craftsPerDayAtMost))
  const cooling = world({timer: 172800})
  const [plan] = craft(cooling, {item: COOLDOWN})
  assert.deepEqual([plan.cooldown.status, plan.cooldown.maxCraftsNow, plan.cooldown.craftsPerDayAtMost], ['cooling', 0, 0.5])
  assert.equal(plan.cooldown.readyAt, new Date((now - 90 + 172800) * 1000).toISOString())
  assert.ok(plan.warnings.some(w => w.code === 'on_cooldown'))
  const row = read(cooling, 'craft_plan').sellRecommendations.board.rows.find(row => row[0] === COOLDOWN)
  if (row) assert.deepEqual([row[9], row[10]], [0, 'check_first'])
  // Two days without a new reading: the old timer still ends in the future.
  cooling.live.characters.x.sections.craftCooldowns.eventTime = now - 90000
  assert.equal(craft(cooling, {item: COOLDOWN})[0].cooldown.maxCraftsNow, 0)
  const cost = read(world(), 'craft_plan', {focus: 'cost', item: String(COOLDOWN), quantity: 20})
  assert.ok(cost.warnings.includes('cooldown_limits_quantity'))
  assert.equal(cost.cooldown.maxCraftsNow, 1)
})

test('a shopping list buys what a cooldown recipe cannot make in time', () => {
  const [plan] = craft(world(), {item: FROM_COOLDOWN, quantity: 4})
  assert.deepEqual(plan.craftSteps.map(s => s.item), [FROM_COOLDOWN])
  assert.deepEqual(plan.shoppingList.items.map(r => [r.item, r.quantity]), [[COOLDOWN, 20]])
  assert.equal(plan.decisions.find(d => d.item === COOLDOWN).craftLimit, 'cooldown')
  // Two inputs of one craft share the transmute clock, so only one of them can be made.
  const limit = {key: 'cooldown:transmute', max: 1, perDay: 1}
  const maker = (id, item) => [{x: recipe(id, item, [[201, 1]]), mats: [[201, 1]], makes: 1, complete: true, limit}]
  const book = Object.fromEntries([11, 12].map(item => [item, {kind: 'lowest', copper: 500, depth: [[500, 9]], source: 'fixture'}]))
  const cart = extra => craftShopping({mats: [[11, 1], [12, 1]], quantity: 1, product: 13, recipe: 'Pair', makes: 1, makers: {11: maker(17559, 11), 12: maker(17560, 12)},
    stock: () => ({total: 0}), itemName: () => null, recipeName: x => x.name, recipeStamp: () => ({}), book, vendorPrice: item => item === 201 ? 10 : null,
    vendorStamp: () => ({}), auctionCost, ...extra})
  assert.equal(cart().shoppingList.totalCopper, 510)
  assert.equal(cart({limit}).shoppingList.totalCopper, 1000)
})

test('daily profit reprices the reagents once the cheap listing is gone', () => {
  const f = world()
  f.live.characters.x.sections.auctionResults = capture({items: Array.from({length: 7}, (_, i) =>
    ({item: THIN, status: 'sold', quantity: 20, house: 'faction', seenListedAt: now - 86400 * (i + 1), at: now - 86400 * (i + 0.5)}))})
  const [withinDepth] = craft(f, {item: THIN})
  assert.ok(withinDepth.salesPerDay > 18 && withinDepth.salesPerDay < 20)
  assert.equal(withinDepth.dailyLimit, undefined)
  for (const mail of f.live.characters.x.sections.auctionResults.data.items) mail.quantity = 25
  const [plan] = craft(f, {item: THIN})
  assert.ok(plan.salesPerDay > 20 && plan.salesPerDay < 25)
  assert.equal(plan.profitPerUnitCopper, 50, 'exclude the single 1c bait listing from replacement cost')
  assert.ok(plan.dailyLimit.profitPerUnitCopper < 300)
  assert.ok(plan.profitPerDayCopper < 2000, 'not 20 sales at the price of one 1c reagent')
  const [good] = craft(f, {item: GOOD})
  assert.equal(good.dailyLimit, undefined)
})

test('quest-bound products have no auction price, and dropped professions make no intermediates', () => {
  const f = world()
  for (const item of [PICKUP, QUEST]) assert.equal(craft(f, {item})[0].copper.sellProductsNet, null)
  f.live.characters.x.recipes.Alchemy.data.recipes = [recipe(908, 109, [[FORMER, 1]])]
  f.live.characters.x.sections.ahScan.data.items = []
  // The former profession is unavailable, but its product can still be bought.
  assert.equal(craft(f, {item: 109})[0].reagentCostCopper, 2500)
  f.live.characters.x.sections.ahScanNeutral.data.items = []
  assert.equal(craft(f, {item: 109})[0].reagentCostCopper, null)
  assert.equal(craft(f, {item: FORMER}).length, 1, 'an exact question still finds the old recipe')
  const gear = {items: {710: ['Ring', 3, 20, 20, 4, 0, 'Neck', ''], 711: ['Bound', 3, 50, 50, 4, 0, 'Neck', '']}}
  Object.assign(f.live.characters.x.sections, {player: capture({class: 'MAGE', level: 60}), equip: capture({items: [[2, 710]]}),
    ahScan: capture({market: 'faction', at: now - 60, items: [lot(711, 100)]})})
  assert.equal(upgradePerGold(gear, null, f.snapshot, f.live, {}, now, 'x').upgrades.length, 1)
  f.snapshot.auctionItems.vendor[711] = [0, null, 4]
  assert.equal(upgradePerGold(gear, null, f.snapshot, f.live, {}, now, 'x').upgrades ?? null, null)
})

test('an evening plan leaves out the cooldowns of a dropped profession', () => {
  const plan = f => eveningPlan({...f, args: {lang: 'en'}, now, db: null, id: 'x'}).cooldowns
  const f = world({timer: 0})
  assert.equal(plan(f).length, 1)
  f.live.characters.x.sections.skills.data.skills = [{name: 'Tailoring', skillLine: 197, rank: 1, max: 75, kind: 'profession'}]
  assert.equal(plan(f), undefined)
})

test('a catalog vendor price that the auction house contradicts is not a cheap leveling route', async () => {
  const f = world({recipes: [recipe(900, GOOD, [[203, 1]])]})
  f.snapshot.auctionItems.vendor[203] = [1, 5, 0]
  f.live.characters.x.sections.ahScan.data.items.push(lot(203, 100, 1000))
  const {shoppingList} = level(f)
  assert.equal(shoppingList.totalCopper, 2000)
  assert.equal(shoppingList.unconfirmedVendor.costCopper, 100)
  // A recipe the player has not learned: the same price rule, the cooldown and the schematic warning.
  const recipeRow = {spell: TRANSMUTE, recipeId: 1, name: 'Transmute', profession: '炼金术', skillLine: 171, skillLevels: {}, source: {name: 'fixture'},
    product: {item: 110, name: 'Bar'}, reagents: [{item: 203, qty: 1, name: 'Ore'}], schematic: {item: 111, name: 'Schematic'}}
  const input = assembleState(f.snapshot, f.live)
  const out = await withForeverRecipe(callTool, async () => ({recipe: recipeRow, siblings: []}), 'craft_plan', {item: '110', quantity: 20, lang: 'en'}, input, now)
  const [plan] = out.structuredContent.plans
  assert.equal(plan.reagentCostCopper, 2000)
  assert.deepEqual(plan.warnings, ['cooldown_limits_quantity'])
  assert.equal(plan.cooldown.maxCraftsNow, 1)
  assert.match(plan.schematicNote, /does not prove/)
  // An unlearned recipe that needs a placed object names it too, even when that object has no price here.
  const bench = {...recipeRow, spell: 1293849, reagents: [{item: 203, qty: 1, name: 'Ore'}]}
  const beside = await withForeverRecipe(callTool, async () => ({recipe: bench, siblings: []}), 'craft_plan', {item: '110', lang: 'en'}, input, now)
  assert.deepEqual(beside.structuredContent.plans[0].stations.map(s => [s.name, s.costCopper]), [["Anarchist's Workbench", null]])
})

test('these facts live in one module', () => {
  assert.equal(vendorFacts(null, null, {auctionItems: {vendor: {1: [0, null, 4]}}})[1].bop, false, 'bop alone misses quest binding')
  const dir = new URL('../server/', import.meta.url)
  for (const file of readdirSync(dir).filter(name => name.endsWith('.mjs') && name !== 'feasibility.mjs')) {
    const text = readFileSync(new URL(file, dir), 'utf8')
    for (const id of [6218, 16207, 10498, 17187, 17566, 11479, 18560]) assert.ok(!new RegExp(`\\b${id}\\b`).test(text), `${file} keeps its own ${id}`)
    assert.doesNotMatch(text, /!\w+(\[\w+\])?\??\.bop\b|\?\.bind [!=]== [14]\b|if \([^)]*\.bop\)/, file + ' decides itself what can be traded')
  }
})

test('a ready clock still limits crafts per day by its real length', () => {
  const ready = {lastSeen: {remainingSeconds: 0}, status: 'was_ready_at_capture', estimatedReadyAt: null, as_of: null}
  const rate = id => craftLimit({id}, ready, 0).shown.craftsPerDayAtMost
  assert.deepEqual([17187, 1317279, 18560, 17559].map(rate), [0.51, 0.51, 0.25, 1])
  assert.equal(craftLimit({id: 18560}, null, 0).shown.cooldownHours, 95)
  assert.equal(craftLimit({id: 22430}, null, 0).key, craftLimit({id: 17187}, null, 0).key, 'one shared transmute clock')
  assert.equal(craftLimit({id: 5}, null, 0), null)
})
