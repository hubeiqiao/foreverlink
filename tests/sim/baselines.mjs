// One-day, unit-yield experiment only. No access to the generator or future outcomes.
import {saleCutPercent, auctionDeposit} from '../../server/auction-deposits.mjs'
import {sum} from './engine.mjs'

export function candidates({live, snapshot, markets, now}) {
  const {sections, recipes} = live.characters.fixture
  const rows = []
  if (!markets.length) {
    markets = [sections.ahScan, sections.ahScanNeutral].map(({data}) => {
      const current = {}, history = {}
      for (const [id, price, units] of data.items) {
        current[id] = [price, price, price, units, null]
        const days = live.priceHistory.fixture[data.market][id] ?? []
        const drops = days.slice(1).map((r, i) => Math.max(0, days[i][3] - r[3]))
        history[id] = {left: [drops.length ? sum(drops) / drops.length : null]}
      }
      return {house: data.market, current, history, observedAt: data.at * 1000}
    })
  }
  for (const book of Object.values(recipes)) for (const {item, mats: [[mat]]} of book.data.recipes) {
    const input = markets[0]?.current[mat]
    if (!input) continue
    for (const m of markets) {
      const quote = m.current[item]
      if (!quote || now * 1000 - m.observedAt >= 10800000) continue
      const {house} = m, [price,,, units, listings] = quote
      const cost = input[1], depth = Math.ceil(input[3] / 4)
      const deposit = auctionDeposit(snapshot.auctionItems.vendor[item][0], house).estimatedCopper[2]
      const net = price - Math.floor(price * saleCutPercent[house] / 100)
      const past = sections.auctionResults.data.items.filter(r => r.item === item && r.house === house && now - r.at <= 7 * 86400)
      const held = (sections.bags.data.items.find(([id]) => id === item)?.[1] ?? 0) +
        sum(sections.auctions.data.houses[house].items, x => x.item === item ? x.quantity : 0)
      rows.push({item, house, price, units, listings, cost, depth, deposit, net, past, held, left: m.history[item].left[0]})
    }
  }
  return rows
}

export function simple(f, one) {
  const seen = new Set()
  return candidates(f).map(r => {
    const speed = sum(r.past, e => e.status === 'sold' ? e.quantity : 0) / 7
    return {...r, score: (r.net - r.cost) * (one ? 1 : speed), quantity: one ? 1 : Math.ceil(speed)}
  }).sort((a, b) => b.score - a.score).filter(r => {
    if (seen.has(r.item) || !(r.score > 0)) return false
    seen.add(r.item)
    r.quantity = Math.max(0, Math.min(r.depth, r.quantity - r.held))
    return r.quantity
  })
}
