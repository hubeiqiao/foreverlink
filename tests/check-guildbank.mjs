import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool, cleanLive} from '../server/mcp-core.mjs'
import {normalizeUpload} from '../server/worker.mjs'
import {hideMixedStorage, isolateReturn} from '../server/character-records.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {liveOrder} from '../server/upload-order.mjs'
import {expanded} from './provenance.mjs'

const id = 'fixture', now = 1796404000
const at = t => new Date(t * 1000).toISOString()
const capture = (data, eventTime = now - 10) => ({source: 'general.log', eventTime, data})
const bank = () => capture({guild: 'Test Guild', viewableTabs: 3, tabs: [
  {index: 1, name: '材料', at: now - 3600, items: [[2589, 20, 3], [2589, 11, 98]]},
  {index: 3, name: 'Cloth', at: now - 10, items: [[2589, 7, 4]]},
]})
const live = (guildbank = bank()) => ({version: 1, updatedAt: now, currentCharacter: id,
  heartbeat: {at: now, gameRunning: true}, characters: {[id]: {sections: {
    player: capture({class: 'MAGE'}), guildbank, bags: capture({items: [[2589, 3]]}),
    bank: capture({items: [[2589, 2]]}), mail: capture({shown: 1, total: 1, mails: [{kind: 'player', days: 5, items: [[2589, 1]]}]}),
  }, recipes: {'First Aid': capture({profession: 'First Aid', recipes: [
    {name: 'Linen Bandage', item: 1251, min: 1, max: 1, mats: [[2589, 2]]},
  ]})}}}})
const hosted = doc => normalizeUpload('/live', doc, {hosted: true}).doc
const read = (doc, name, args) => expanded(callTool)(resolveTool(name, args), args,
  assembleState({characters: [{id}], auctionItems: {itemNames: {2589: 'Linen Cloth'}}}, doc), now).structuredContent
const detail = (doc, offset = 0) => read(doc, 'character', {view: 'detail', section: 'guildbank', offset}).guildbank
const inventory = (doc, item = '2589') => read(doc, 'economy', {view: 'inventory', item})

for (const [path, project] of [['local', doc => doc], ['Cloud', hosted]]) {
  test(path + ' dates the loaded tabs separately and keeps shared stock out of personal and craft totals', () => {
    const doc = project(live())
    const vault = detail(doc)
    assert.equal(vault.guild, 'Test Guild')
    assert.equal(vault.status, 'partial')
    assert.equal(vault.viewableTabs, 3)
    assert.deepEqual(vault.tabs.map(t => [t.index, t.name, t.as_of]), [[1, '材料', at(now - 3600)], [3, 'Cloth', at(now - 10)]])
    assert.deepEqual(vault.items.map(i => [i.id, i.count, i.tab, i.slot, i.as_of]), [
      [2589, 20, 1, 3, at(now - 3600)], [2589, 11, 1, 98, at(now - 3600)], [2589, 7, 3, 4, at(now - 10)]])
    assert.equal(vault.items[0].name, 'Linen Cloth')
    assert.equal(vault.src, 'general.log/guildbank')
    assert.equal(read(doc, 'character', {view: 'sources'}).sources.live.guildbank.as_of, at(now - 10))
    assert.equal(read(doc, 'character', {view: 'status'}).sections.guildbank.eventTime, at(now - 10))
    assert.equal(read(doc, 'character', {view: 'detail'}).guildbank.count, 3)
    const stock = inventory(doc)
    assert.deepEqual([stock.guildbank.count, stock.guildbank.status, stock.guildbank.ageSeconds], [38, 'partial', 3600])
    assert.equal(stock.guildbank.as_of, at(now - 3600))
    assert.equal(stock.guildbank.confirmedAt, undefined)
    assert.equal(stock.guildbank.includedInTotal, false)
    assert.equal(stock.observedTotal, 6)
    assert.equal(stock.status, 'known')
    assert.equal(inventory(doc, '999').guildbank.count, null)
    const plan = read(doc, 'economy', {view: 'craft', recipe: 'bandage', quantity: 10})
    const reagent = plan.plans[0].reagents[0]
    assert.deepEqual([reagent.have.total, reagent.toBuy, reagent.have.guildbank], [6, 14, undefined])
    const sections = doc.characters[id].sections
    delete sections.bank
    delete sections.mail
    delete sections.bags
    assert.equal(inventory(doc).observedTotal, null)
    assert.equal(inventory(doc).guildbank.count, 38)
  })
}

test('unopened, empty and paged guild tabs are distinct', () => {
  const unopened = live()
  delete unopened.characters[id].sections.guildbank
  const missing = detail(unopened)
  assert.equal(missing.status, 'unknown')
  assert.equal(missing.count, null)
  assert.match(missing.why, /open.*guild bank/i)
  const row = bank()
  row.data.tabs = [{index: 1, name: 'Supplies', at: row.eventTime, items: []}]
  row.data.viewableTabs = 1
  assert.equal(inventory(hosted(live(row))).guildbank.count, 0)
  const items = row.data.tabs[0].items
  for (let i = 1; i <= 98; ++i) items.push([2589, 1, i])
  const doc = hosted(live(row))
  const slots = []
  let offset = 0
  do {
    const page = detail(doc, offset)
    assert.equal(page.count, 98)
    slots.push(...page.items.map(i => i.slot))
    offset = page.nextOffset
  } while (offset && offset < 98)
  assert.deepEqual(slots, items.map(i => i[2]))
})

test('both readers whitelist fields and reject corrupt slots instead of reporting empty', () => {
  const key = '!FLK2:guildbank'.padEnd(121, '_')
  for (const project of [doc => doc, hosted]) {
    for (const supplement of [true, false]) {
      const doc = live()
      const c = doc.characters[id]
      const data = c.sections.guildbank.data
      data.transactions = ['PrivatePlayer']
      data.tabs[0].owner = 'PrivatePlayer'
      if (supplement) {
        delete c.sections.guildbank
        c.recipes[key] = capture({profession: key, count: 1, recipes: [{name: JSON.stringify(data)}]})
      }
      const clean = assembleState(null, project(doc)).live
      assert.equal(inventory(clean).guildbank.count, 38)
      assert.doesNotMatch(JSON.stringify(clean), /PrivatePlayer|transactions|!FLK2:/)
    }
    for (const bad of [[[1, 2, 99]], [[1, 0, 1]], [[1, 2, 1], [1, 2, 1]], [[1, 2, 1, 'PrivatePlayer']]]) {
      const row = bank()
      row.data.tabs[0].items = bad
      assert.equal(detail(project(live(row))).status, 'unknown')
    }
  }
})

test('retention is owner-scoped and mixed storage needs a fresh read of every listed tab', () => {
  const previous = live()
  const next = live()
  delete next.characters[id].sections.guildbank
  cleanLive(next, previous)
  assert.deepEqual(next.characters[id].sections.guildbank, bank())
  const alt = {currentCharacter: 'alt', characters: {alt: {sections: {}}}}
  cleanLive(alt, previous)
  assert.equal(alt.characters.alt.sections.guildbank, undefined)
  const input = {owner: id, live: previous, identity: {collision: {unverifiedThrough: now - 30}}}
  hideMixedStorage(input)
  assert.equal(input.live.characters[id].sections.guildbank, undefined)
  const row = previous.characters[id]
  row.sections.player.eventTime = now - 60
  isolateReturn(previous, row)
  assert.equal(row.sections.guildbank, undefined)
  const fresh = bank()
  fresh.data.tabs[0].at = now - 20
  row.sections.guildbank = fresh
  isolateReturn(previous, row)
  assert.deepEqual(row.sections.guildbank, fresh)
})

test('a fast helper clock cannot put a tab in the future or refresh older tabs', () => {
  const future = Math.floor(Date.now() / 1000) + 7200
  const doc = live()
  doc.updatedAt = doc.heartbeat.at = future
  const vault = doc.characters[id].sections.guildbank
  vault.eventTime = vault.data.tabs[1].at = future
  vault.data.tabs[0].at = future - 300
  assert.equal(liveOrder(doc, null, id), undefined)
  assert.ok(vault.eventTime <= Date.now() / 1000)
  assert.equal(vault.data.tabs[1].at, vault.eventTime)
  assert.equal(vault.data.tabs[0].at, vault.eventTime - 300)
})

test('older addon capability bits still use the pre-guild-bank ordering', () => {
  const doc = live()
  const key = '!FLK1:hello'.padEnd(121, '_')
  const owner = doc.characters[id]
  owner.client = capture({version: '0.4.47'})
  // The released list had 105 names, with GetInboxItemLink at zero-based index 45.
  const caps = '0'.repeat(45) + '1' + '0'.repeat(59)
  owner.recipes[key] = capture({profession: key, count: 1, recipes: [{name: JSON.stringify({caps})}]})
  const flags = hosted(doc).characters[id].client.data.caps
  assert.deepEqual(Object.keys(flags).filter(name => flags[name]), ['GetInboxItemLink'])
  assert.equal(flags.GetGuildBankItemLink, undefined)
})

test('an addon older than 0.4.48 is told to update before opening the guild bank', async () => {
  const {guildBankDetail} = await import('../server/guild-bank.mjs')
  const stale = guildBankDetail(null, 0, 0, null, '0.4.44')
  assert.ok(stale.why.length <= 120)
  assert.match(stale.step, /0\.4\.44\. Update it to 0\.4\.48 or later/)
  assert.equal(guildBankDetail(null, 0, 0, null, '0.4.48').step, undefined)
  assert.match(guildBankDetail(null, 0, 0, null, null).why, /^Open the guild bank/)
})
