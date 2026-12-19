import assert from 'node:assert/strict'
import {mkdtemp, readdir, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {dryRun} from '../scripts/market-dryrun.mjs'

const dir = await mkdtemp(join(tmpdir(), 'synthetic-report-'))
const now = Date.parse('2026-12-19T12:00:00Z'), at = now / 1000 - 100
const owner = 'synthetic-private-id'
const capture = data => ({eventTime: at, source:'fixture', data})
const lot = (item, price) => [item, price, 200, 200, price, [[price, 200]]]
const docs = {'latest.json': {region:'US', characters:[{id:owner,name:'PrivateHero',realm:'PrivatePlace',copper:7987654321}],
  auctionItems:{vendor:{13510:[0,null,0]}, itemNames:{13510:'Flask of the Titans',8846:'Gromsblood'},
    itemNamesZh:{13510:'泰坦合剂',8846:'格罗姆之血'}}},
  'live-state.json':{currentCharacter:owner,characters:{[owner]:{sections:{bags:capture({items:[[8846,87]]})},
    recipes:{Alchemy:capture({recipes:[{name:'Flask of the Titans',item:13510,min:1,max:1,mats:[[8846,20]]}]})}}}},
  'live-market.json':{scans:{[owner]:{ahScan:capture({market:'faction',at,items:[lot(13510,500),lot(8846,10)]})}}},
  'catalog.json':{items:{8846:{n:'Gromsblood'},13510:{n:'Flask of the Titans'}}}}
const calls = []
const fetchImpl = async (url, init) => {
  calls.push(String(url))
  assert.equal(init.body, undefined)
  if (url.endsWith('items.csv')) return new Response('itemId,marketValue,historical,avgSalePrice,saleRate,soldPerDay,updatedAt\n' +
    '13510,500,400,475,0.25,3,2026-12-19T00:00:00Z')
  if (url.endsWith('robots.txt')) return new Response('User-agent: *\nAllow: /')
  if (url.endsWith('2403040.json')) return Response.json({id:2403040,title:'WoW: Forever Hotfixes',post_stream:{posts:[
    {id:100,post_number:7,staff:true,created_at:'2026-12-18T00:00:00Z',
      cooked:'<h2>December 11, 2026</h2><h3>Alchemy</h3><ul><li>Flask of the Titans now requires 20 Gromsblood (was 30).</li></ul>'},
  ],stream:[100,200]}})
  throw Error('Unexpected upstream')
}
try {
  for (const [file, doc] of Object.entries(docs)) await writeFile(join(dir, file),JSON.stringify(doc))
  const reports = await dryRun({state:dir,region:'us',now,fetchImpl})
  assert.deepEqual(calls.sort(), ['https://public-data.tradeskillmaster.com/forever/us/region/items.csv',
    'https://us.forums.blizzard.com/en/wow/t/2403040.json','https://us.forums.blizzard.com/robots.txt'])
  for (const lang of ['en','zh']) {
    const r = reports[lang]
    assert.ok(r.responseBytes <= 48 * 1024 && r.elapsedMs > 0)
    assert.ok(r.reportBytes > 0 && r.reportBytes <= 20000)
    assert.equal(r.diagnostics.evaluated,1)
    assert.equal(r.diagnostics.rejectionCounts.below_profit_floor,1)
    assert.equal(r.diagnostics.topRejected[0].reason,'below_profit_floor')
    assert.equal(r.diagnostics.topRejected[0].profitPerDayCopper,822)
    assert.equal(r.stable.length,0)
    assert.equal(r.changesBasis, 'cached_official_notes')
    assert.equal(r.impactChains.length,1)
    assert.equal(r.impactChains[0].cost.newCopper,200)
    assert.ok(r.impactChains[0].url.endsWith('/7'))
    assert.equal(r.counts.stable,r.stable.length)
    assert.doesNotMatch(JSON.stringify(r), /PrivateHero|PrivatePlace|synthetic-private-id|7987654321|bags|availableUnits|character|stock|realm|sourceTable/i)
  }
  assert.deepEqual((await readdir(dir)).sort(),Object.keys(docs).sort())
  await assert.rejects(dryRun({state:dir, region:'us', now, fetchImpl: async () => new Response(null,{status:503})}))
  console.log('Read-only bilingual market dry run shares one public download per source and emits only the report.')
} finally { await rm(dir,{recursive:true,force:true}) }
