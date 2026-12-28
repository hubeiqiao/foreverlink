// Synthetic fixtures only. Exercise the live tool and its public-market rerank without a history checkout.
import {liveQuery} from '../../server/live-tools.mjs'
import {sellQuery} from '../../server/sell-recommendations.mjs'

export async function engine() {
  return async ({snapshot, live, now, markets}) => {
    const {sellRecommendations: report} = liveQuery(snapshot, live, 'craft_plan', {lang: 'en'}, now)
    return markets.length ? sellQuery(report).rank(markets, now * 1000) : report
  }
}
export const day = 86400, epoch = Date.UTC(2026, 11, 21, 12) / 1000
export const houses = ['faction', 'neutral']
export const sum = (rows, fn = x => x) => rows.reduce((a, x) => a + fn(x), 0)
export const gold = c => +(c / 10000).toFixed(3)
export const lot = (id, p, n) => [id, p, n, n, p, [[p, n]]]
export function fixture({now = epoch, cash = 2500000, goods, results = [], held = [], open = [], age = 1800,
  history = {faction: {}, neutral: {}}, publicData = true}) {
  const capture = data => ({source: 'synthetic', eventTime: now - 60, data})
  const vendor = {}, itemNames = {}, recipes = {}
  const books = {faction: [], neutral: []}, markets = []
  for (const {item, name = 'Product ' + item, mat = item + 1000000, cost, depth = 400, yieldUnits = 1,
    profession = 'Engineering', sell = 20, quotes, requires = []} of goods) {
    vendor[item] = [sell, null, 0]
    itemNames[item] = name
    itemNames[mat] = 'Input ' + mat
    recipes[profession] ??= capture({profession, recipes: []})
    recipes[profession].data.recipes.push({id: item + 2000000, item, name, min: yieldUnits, max: yieldUnits, mats: [[mat, 1]], requires})
    books.faction.push(lot(mat, cost, depth))
    for (const [house, q] of Object.entries(quotes)) books[house].push(lot(item, q.price, q.units))
  }
  const sections = {player: capture({money: cash, level: 60, faction: 'Alliance'}), bags: capture({items: held}),
    auctions: capture({houses: {}}), auctionResults: capture({items: results})}
  for (const house of houses) {
    sections.auctions.data.houses[house] = {at: now - 60, items: open.filter(r => r.house === house)}
    sections[house === 'faction' ? 'ahScan' : 'ahScanNeutral'] = {...capture({market: house, at: now - age, items: books[house]}), eventTime: now - age}
    if (!publicData) continue
    const observedAt = (now - 300) * 1000, current = {}, series = {}
    for (const [id, p, n] of books[house]) {
      const q = goods.find(g => g.item === id)?.quotes[house]
      const left = q?.left ?? 0
      const row = [p, p, p, n, q?.listings ?? 8, Math.floor(left / 24), false]
      current[id] = row
      const hourly = [3, 2, 1, 0].map(h => [observedAt - h * 3600000, ...row])
      series[id] = {hourly, left: [left, day * 1000, 25], daily: (history[house][id] ?? []).map(([d, v,, u]) => [d, v, u])}
    }
    markets.push({house, region: 'us', mapping: 'reported', label: house, selection: 'detected from your scan',
      observedAt, fetchedAt: observedAt, complete: true, current, history: series})
  }
  const snapshot = {region: 'US', characters: [{id: 'fixture', faction: 'Alliance'}], auctionItems: {itemNames, vendor}}
  const live = {currentCharacter: 'fixture', characters: {fixture: {sections, recipes}}, priceHistory: {fixture: history}}
  return {live, snapshot, now, markets}
}
