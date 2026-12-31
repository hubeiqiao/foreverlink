import assert from 'node:assert/strict'
import test from 'node:test'
import {build} from 'esbuild'
import {Miniflare, convertV4MiniflareOptions} from 'miniflare'

test('only flips read the latest five observed levels and a replacement cannot retain a sold level', async t => {
  const contents = `
    export {PublicAuctionMarket} from './cloud/public-auctions.mjs'
    export default {async fetch(req, env) {
      const house = env.HOUSE.get(env.HOUSE.idFromName('fixture'))
      const refresh = await house.refresh('us', 110, 'fixture')
      return Response.json({refresh, flips: await house.quotes([42], 0, Date.now(), 'flips'),
        craft: await house.quotes([42], 0, Date.now(), true), history: await house.quotes([42], 7)})
    }}`
  const bundle = await build({stdin: {contents, resolveDir: process.cwd()}, bundle: true, write: false,
    format: 'esm', external: ['cloudflare:workers', 'node:*']})
  let prices = [10, 11, 12, 13, 14, 15, 10], age = 3600000
  const mf = new Miniflare(convertV4MiniflareOptions({script: bundle.outputFiles[0].text, modules: true,
    compatibilityDate: '2026-03-17', compatibilityFlags: ['nodejs_compat'],
    durableObjects: {HOUSE: {className: 'PublicAuctionMarket', useSQLite: true}},
    outboundService: req => {
      const commodity = new URL(req.url).pathname.endsWith('/commodities')
      const auctions = (commodity ? prices : []).map((unit_price, i) => ({id: i + 1, item: {id: 42}, quantity: 5, time_left: 'LONG', unit_price}))
      return Response.json({id: 110, auctions}, {headers: {'Last-Modified': new Date(Date.now() - age).toUTCString()}})
    }}))
  t.after(() => mf.dispose())
  const run = async () => (await mf.dispatchFetch('https://fixture.invalid/')).json()
  const {flips, craft, history, refresh} = await run()
  assert.equal(refresh.ok, true, JSON.stringify(refresh))
  assert.deepEqual(flips.depth[42], [[10, 10], [11, 5], [12, 5], [13, 5], [14, 5]])
  assert.equal(craft.depth, undefined)
  assert.equal(history.depth, undefined)
  assert.deepEqual(flips.current, craft.current)
  prices = [13, 14, 15]
  age = 60000
  const next = await run()
  assert.deepEqual(next.flips.depth[42], [[13, 5], [14, 5], [15, 5]])
})
