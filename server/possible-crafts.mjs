// What a character could be able to make when the game has shown a profession's rank but not its recipes.
// These rows are never learned recipes: they stay out of plans, counts and makeList. The public guide is asked for the
// profession alone. Rank, prices and the character stay here.
import {craftReportRequested, canonProf, armoryRanks, englishItem, fullScan, profName, profOf, recipeNamer, recipeReview, recipeSets, skillRank, vendorFacts} from './live-tools.mjs'
import {matchOwnScan} from './public-auctions.mjs'
import {recipeKey} from './market-impact.mjs'
import {sellQuery} from './sell-recommendations.mjs'
import {WUXIAN_ORIGIN, WUXIAN_SOURCE} from './wuxian-client.mjs'

const MOST = 2 // professions looked up in one answer
const ROWS = 12
// Professions with a public route. The two that everyone can learn come after the ones a player chose.
const GUIDES = ['Alchemy', 'Blacksmithing', 'Enchanting', 'Engineering', 'Leatherworking', 'Tailoring', 'Mining', 'Cooking', 'First Aid']
const bound = new WeakMap()
export const possibleCrafts = result => bound.get(result)

export function possibleRequest(name, args, out, input) {
  if (name !== 'craft_plan' || !craftReportRequested(args) || out.status !== 'unknown') return null
  const c = input.live?.characters?.[input.owner], saved = input.snapshot?.characters?.find(row => row.id === input.owner)
  const sets = recipeSets(c, saved)
  const known = c ? (c.sections?.skills?.data?.skills ?? []).map(row => canonProf(row.name, row.skillLine))
    .map(prof => ({prof, ...skillRank(c, prof)})) : saved ? [] : armoryRanks(input.armory, c)
  const asked = String(args.profession ?? '').trim(), wanted = asked && profOf(c, asked).toLowerCase()
  const rows = GUIDES.flatMap(prof => known.find(row => row.prof === prof && row.rank > 0) ?? [])
    .filter(({prof}) => !sets[prof] && !(prof === 'Mining' && (sets.Smelting || sets['熔炼'])) && (!wanted || prof.toLowerCase() === wanted))
  return rows.length ? {rows: rows.slice(0, MOST), more: rows.slice(MOST), c, saved} : null
}

const blocked = {
  daily_limit: ['ForeverLink has used today’s shared lookups of the public recipe guide.', 'ForeverLink 今天的公共配方查询次数已经用完。'],
  rate_limited: ['The public recipe guide asked ForeverLink to wait.', '公共配方网站要求稍后再查。'],
  request_failed: ['The public recipe guide could not be read. Ask again in about 15 minutes.', '公共配方网站暂时读不到，约 15 分钟后再问一次。'],
  pending: ['The public recipe guide is still loading. Ask again in a minute.', '公共配方还在读取，一分钟后再问一次。'],
}
const taught = {'训练师': 'trainer', '商人卖的图样': 'recipe sold by a vendor', '拍卖行的图样': 'recipe from the auction house', '不详，按训练师算': 'not listed'}

// The guide route up to the character's rank, with the recipe pages read so far.
function candidates({prof, rank}, entry, input, now) {
  const first = new Map()
  for (const band of entry.guide.bands) if (!first.has(band.recipeId)) first.set(band.recipeId, band)
  const pages = new Map(entry.recipes.map(page => [page.recipeId, page]))
  const rows = [...first.values()].map(band => ({band, prof, page: pages.get(band.recipeId)}))
    .filter(({band, page}) => (page?.skillLevels.learn ?? band.from) <= rank)
  const {outdated} = recipeReview(rows.filter(row => row.page).map(({page}) => synthetic(page)), input, now)
  return rows.filter(({page}) => !page || !outdated.get(recipeKey(synthetic(page))))
}
// An old cached page has no quantity. One is the least a craft makes.
const synthetic = page => ({id: page.spell, spell: page.spell, name: page.name, item: page.product?.item, min: page.product?.qty ?? 1, max: page.product?.qty ?? 1,
  mats: page.reagents.map(row => [row.item, row.qty])})

// The same sales engine that ranks learned recipes, run once on these recipes alone. Only its ranking is used.
function ranking(call, args, input, {c}, rows, noDeposit, now) {
  const recipes = {}
  for (const {prof, rank, skillLine, list} of rows) if (list.length) recipes[prof] = {eventTime: now, observedAt: now, source: WUXIAN_SOURCE, data: {skillLine, rank, recipes: list}}
  if (!Object.keys(recipes).length) return null
  const {owner} = input, armory = input.armory?.data, region = input.snapshot?.region ?? input.live?.region ?? input.armory?.link?.region
  const id = c ? owner : 'armory'
  // An unknown vendor price only hides the deposit. Such a product counts with the smallest one, and its row says so.
  const {vendor, ...names} = input.snapshot?.auctionItems ?? {}
  const snapshot = {characters: [], ...input.snapshot, region, auctionItems: {...names, vendor: {...vendor, ...Object.fromEntries([...noDeposit].map(([item, fact]) => [item, [0, fact?.buy ?? null, fact?.bind]]))}}}
  const character = c ? {...c, recipes} : {recipes, events: [], unavailable: {}, sections: {
    player: {eventTime: now, observedAt: now, source: 'armory', data: {class: armory.class, faction: armory.faction, level: armory.level}}}}
  const result = call('craft_plan', {lang: args.lang},
    {...input, owner: id, current: id, armory: undefined, armoryOnly: false, snapshot, live: {...input.live, updatedAt: now, region, currentCharacter: id, characters: {[id]: character}}}, now)
  return sellQuery(result)
}

function salesEvidence(rate) {
  if (rate?.salesBasis === 'own_sales') return 'own_sales'
  return rate?.dropsPerDay > 0 && rate.pace !== 'region_best_case' ? 'estimated_from_listings' : 'region_best_case'
}

export function bindPossibleCrafts(result, call, args, input, request, plan, now) {
  const zh = args.lang === 'zh', {c, saved} = request, {db, snapshot} = input, say = pair => pair[zh ? 1 : 0]
  const label = prof => profName(prof, {lang: zh ? 'zh' : 'en'}, db)
  const itemName = (item, name) => zh ? name : englishItem(db, item, snapshot?.auctionItems?.itemNames?.[item], name) || name
  const recipeName = recipeNamer(saved, {lang: zh ? 'zh' : 'en'}, db)
  const found = request.rows.map((row, i) => {
    const entry = plan?.professions?.[i]
    return {...row, entry, list: entry?.guide ? candidates(row, entry, input, now) : []}
  })
  const read = found.filter(row => row.entry?.guide)
  const credit = {source: WUXIAN_SOURCE, credit: zh ? '配方来源：无限图鉴 wuxianwow.com，请附上链接。' : 'Recipes from 无限图鉴 wuxianwow.com. Cite it with the link.'}
  const professions = found.map(({prof, rank, max, rank_as_of, rank_source, entry, list}) => ({profession: label(prof), rank, max, rank_as_of, rank_source,
    ...(entry?.guide ? {link: entry.guide.url, recipesInReach: list.length, recipesRead: list.filter(row => row.page).length} : {status: 'unavailable'})}))
  const notLookedUp = request.more.map(({prof}) => label(prof))
  const rest = notLookedUp.length ? {notLookedUp} : {}
  if (!read.length) {
    const reason = plan?.pending ? 'pending' : found.find(row => row.entry?.block)?.entry.block.reason ?? 'request_failed'
    bound.set(result, {ids: [], attach: base => attach(base, {status: plan?.pending ? 'pending' : 'unavailable', reason, why: say(blocked[reason] ?? blocked.request_failed),
      src: WUXIAN_SOURCE, as_of: null, professions, ...rest})})
    return result
  }
  const made = row => row.page?.product?.item && row.page.reagents.length
  const facts = vendorFacts(c, saved, snapshot)
  const noDeposit = new Map(read.flatMap(row => row.list).filter(row => made(row) && facts[row.page.product.item]?.sell == null).map(({page}) => [page.product.item, facts[page.product.item]]))
  let query = null
  try {
    query = ranking(call, args, input, request, read.map(row => ({prof: row.prof, rank: row.rank, skillLine: row.entry.guide.skillLine,
      list: row.list.filter(made).map(({page}) => synthetic(page))})), noDeposit, now)
  } catch { /* The recipes are still worth showing without a ranking. */ }
  const rows = read.flatMap(row => row.list), items = [...new Set(rows.filter(made).flatMap(({page}) => [page.product.item, ...page.reagents.map(r => r.item)]))]
  const describe = ({band, prof, page}) => ({
    recipe: page ? recipeName({id: page.spell, spell: page.spell, name: page.name, item: page.product?.item}) : band.name, profession: label(prof),
    ...(page?.product ? {product: {item: page.product.item, name: itemName(page.product.item, page.product.name)}, makes: page.product.qty ?? 'at least 1'} : {}),
    learnLevel: page?.skillLevels.learn ?? 'not listed', learnedFrom: zh ? band.learn ?? '未列出' : taught[band.learn] ?? 'not listed',
    ...(page || band.reagents ? {reagents: (page?.reagents ?? band.reagents).map(({item, qty, name}) => ({item, name: itemName(item, name) ?? null, count: qty}))} : {}),
    link: WUXIAN_ORIGIN + '/recipe/' + band.recipeId})
  bound.set(result, {ids: [...new Set([...items, ...query?.ids ?? []])], attach: async (base, markets, at, research) => {
    const scans = Object.fromEntries(['faction', 'neutral'].map(house => [house, fullScan(c, snapshot, saved, house)]))
    const cn = research.marketRegion === 'CN'
    const sell = await query?.rank(cn ? [] : markets.map(market => matchOwnScan(market, scans[market.house])), at, {...research, news: input.news, requested: markets.length > 0}).catch(() => null)
    const {columns = [], rows: cells = []} = sell?.makeList ?? {}, rateAt = (item, house) => sell?.planRates?.[house]?.[item]
    const listed = new Map(rows.filter(made).map(row => [row.page.product.item, row]))
    const ranked = cells.flatMap(values => {
      const cell = Object.fromEntries(columns.map((key, i) => [key, values[i]])), row = listed.get(cell.item)
      // A craft to try once has no counted sales, so it is no ranking.
      if (!row || !(cell.unitsPerDay > 0)) return []
      listed.delete(cell.item)
      return {...describe(row), house: cell.house, price: cell.price, cost: cell.cost, netPerUnit: cell.netPerUnit, unitsPerDay: cell.unitsPerDay, profitPerDay: cell.profitPerDay,
        salesEvidence: salesEvidence(rateAt(cell.item, cell.house)), ...(noDeposit.has(cell.item) ? {depositNotCounted: true} : {}), ...(cell.note ? {note: cell.note} : {})}
    })
    // What is counted at this house comes before a rate for the whole region, and a slow seller comes last.
    const order = row => /slow_market|unproven_price|hold|check_first|avoid/.test(row.note) ? 2 : row.salesEvidence === 'region_best_case' ? 1 : 0
    ranked.sort((a, b) => order(a) - order(b))
    const taken = new Set(ranked.map(row => row.link)), sellsAs = new Set(ranked.map(row => row.product.item)), quotes = cn ? markets[0]?.current ?? {} : {}
    const notRanked = rows.map(row => [row, describe(row)]).filter(([, shown]) => !taken.has(shown.link)).map(([row, shown]) => {
      const item = row.page?.product?.item, rate = ['faction', 'neutral'].map(house => rateAt(item, house)).find(rate => rate?.salesPerDay > 0) ?? rateAt(item, 'faction') ?? rateAt(item, 'neutral'), quote = quotes[row.page?.product?.item]
      const costs = row.page?.reagents.map(r => quotes[r.item]?.median * r.qty)
      return {...shown, notRankedBecause: !row.page ? 'recipe_page_not_read_yet' : !made(row) ? 'nothing_to_sell' : sellsAs.has(row.page.product.item) ? 'product_ranked_above' : !rate && !quote ? 'no_price' : !(rate?.salesPerDay > 0) ? 'no_sales_evidence' : 'no_profit_now',
        ...(quote?.median > 0 ? {listing: {medianCopper: quote.median, ...(costs.every(n => n > 0) ? {reagentsMedianCopper: Math.round(costs.reduce((a, b) => a + b, 0))} : {}),
          as_of: new Date(quote.observedAt).toISOString()}} : {})}
    })
    const dates = read.flatMap(row => [row.entry.guide.as_of, ...row.entry.recipes.map(page => page.as_of)]).filter(Boolean).sort()
    const unread = notRanked.filter(row => row.notRankedBecause === 'recipe_page_not_read_yet').length
    return attach(base, {status: 'not_confirmed_learned', src: WUXIAN_SOURCE, as_of: dates[0] ?? null, ...(dates.length ? {} : {why: say(blocked.pending)}),
      note: zh ? '这些不是已确认学会的配方。它们来自公共冲级路线（只含这门专业的一部分配方），按专业等级推算可能会做。推荐前先请玩家在专业窗口里确认学会了。打开专业窗口后才会有真实的配方列表。'
        : 'Not confirmed as learned. These come from a public leveling route, which has only some of the profession’s recipes, and are within the profession rank. Have the player check a recipe in the profession window before recommending it. The real list still needs each window opened once.',
      salesNote: zh ? '按每天卖得动多少排序，不按单件利润。region_best_case 是整个大区的销量，只是最好的情况，不是实测。estimated_from_listings 按下架数量估算。notRanked 里没有销量依据的，不要推荐。'
        : 'Ranked by what sells in a day, never by profit per unit. region_best_case uses the whole region’s sales: a best case, not a measurement. estimated_from_listings counts listings that left the house. Never recommend a notRanked row for profit.',
      professions, ...rest, ranked, notRanked, ...(unread ? {unreadRecipes: unread, unreadNote: zh ? '还有配方没读完，再问一次会继续读。' : 'Ask again to read the remaining recipes.'} : {}), ...credit})
  }})
  return result
}

const encoder = new TextEncoder()
const fits = result => encoder.encode(JSON.stringify(result)).byteLength + 1024 <= 48 * 1024
// The rest of the answer stays as it was. Rows of this block give way first, and the block last.
function attach(result, block) {
  const [content] = result.content, text = JSON.parse(content.text)
  let sources = result.structuredContent.sourceTable
  if (sources) {
    const key = Object.keys(sources).find(key => sources[key] === block.src) ?? 's' + (Object.keys(sources).length + 1)
    sources = {...sources, [key]: block.src}
    block = {...block, src: key}
  }
  const more = block.status === 'not_confirmed_learned' ? ' Meanwhile possibleCrafts lists what this rank may be able to make.' : ''
  const add = ({notLive, playerSteps, ...data}, value) => ({...(notLive ? {notLive} : {}), ...(playerSteps ? {playerSteps} : {}), ...data,
    ...(data.reason ? {reason: data.reason + more} : {}), possibleCrafts: value, ...(sources ? {sourceTable: sources} : {})})
  for (let most = ROWS; most >= 0; most -= 2) {
    const cut = key => block[key]?.length > most
    const value = {...block, ...(block.ranked ? {ranked: block.ranked.slice(0, most), notRanked: block.notRanked.slice(0, most)} : {}),
      ...(cut('ranked') || cut('notRanked') ? {truncated: {ranked: block.ranked.length, notRanked: block.notRanked.length}} : {})}
    const next = {...result, structuredContent: add(result.structuredContent, value), content: [{...content, text: JSON.stringify(add(text, value))}, ...result.content.slice(1)]}
    if (fits(next)) return next
    if (!block.ranked) break
  }
  return result
}
