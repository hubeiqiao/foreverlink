import assert from 'node:assert/strict'
import {test} from 'node:test'
import {projectLive} from '../server/live-schema.mjs'
import {priceBook, priceHistory} from '../server/live-tools.mjs'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {evidenceFor} from '../server/evidence.mjs'

const now = 1796400060, id = 'fixture'
const prices = [{id: 2453, min: 120, ageDays: 0, vendor: 50}]
const capture = (market, source) => {
  const kind = {faction: 'prices', neutral: 'pricesNeutral', saved: 'pricesSaved'}[market]
  const row = {eventTime: now - 10, source: 'general.log', data: {market, source, prices}}
  const live = projectLive({currentCharacter: id, characters: {[id]: {sections: {[kind]: row}}}})
  return {live, section: live.characters[id].sections[kind].data}
}

for (const [provider, label] of [['Compatible API', 'Compatible API'], ['Future provider', 'Auction price'], [undefined, 'Auction price']]) {
  test('house and saved quotes retain prices and use safe attribution for ' + (provider ?? 'no source'), () => {
    for (const market of ['faction', 'neutral', 'saved']) {
      const {live, section} = capture(market, provider)
      assert.deepEqual(section.prices, prices)
      assert.equal(section.market, market)
      assert.equal(section.source, provider === 'Compatible API' ? provider : undefined)
      const quote = priceBook(live.characters[id], null, null, now, market === 'neutral' ? 'neutral' : 'faction')[2453]
      const source = label + ' (addon read)'
      assert.deepEqual([quote.source, quote.copper], [source, 120])
      const history = priceHistory(live, null, {item: 2453}, now)
      const series = history.series[market === 'saved' ? 'house-unknown' : market]
      assert.equal(series.quote.source, source)
      assert.deepEqual(series.sources, [source])
      assert.doesNotMatch(JSON.stringify(history), /Auctionator|Future provider/)
      if (market === 'saved') {
        const result = callTool('price', {item: '2453'}, assembleState(null, live), now).structuredContent
        const evidence = evidenceFor('price', result, {live}, id, {}, now)
        assert.ok(evidence.observations.some(row => row.src.includes(label)))
        assert.doesNotMatch(evidence.src, /Auctionator/)
      }
    }
    const genuine = capture('faction', 'Auctionator')
    assert.equal(priceBook(genuine.live.characters[id], null, null, now)[2453].source, 'Auctionator (addon read)')
  })
}
