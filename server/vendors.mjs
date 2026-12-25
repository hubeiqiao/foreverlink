import {englishItem, loadedAddonVersion} from './live-tools.mjs'
import {unread} from './character-panels.mjs'
import {textMatches} from './instance-names.mjs'
import {english} from './name-catalog.mjs'
import {vendorSlots, vendorNames} from './history-schema.mjs'
import {newerAddon, steps} from './player-steps.mjs'

// What vendors sold when this player had their window open (docs/OLD-HELPERS.md). A vendor nobody opened is unknown.
const VENDOR_ADDON = '0.4.70'
const FULL = 0
const LISTS = ['complete', 'may be filtered', 'incomplete']
const iso = t => new Date(t * 1000).toISOString()

export const isVendorSection = section => typeof section === 'string' && /^vendors?(?:\.|$)/.test(section)

function vendorNeeds(c, step = 'one visit: open that vendor and the addon reads its list') {
  const version = loadedAddonVersion(c)
  return version && version.localeCompare(VENDOR_ADDON, 'en', {numeric: true}) >= 0 ? step + steps('vendor')
    : newerAddon(version, VENDOR_ADDON, ', then open that vendor') + steps('vendor')
}

function lists(c) {
  const section = c?.sections?.vendors
  if (!Array.isArray(section?.data?.rows)) return null
  return section.data.rows.map(([npc, at, state, total, special, map, x, y, name, zone, cells, names]) =>
    ({npc, at, state, total, special: special === 1, map, x, y, name, zone, slots: vendorSlots(cells), names: vendorNames(names)}))
    .sort((a, b) => b.at - a.at)
}

const vendorName = (row, db, lang) => {
  const npc = db?.npcs?.[row.npc]
  return (lang === 'en' ? english(row.name, npc?.n) : row.name || npc?.zn) || row.name || npc?.n || null
}
const named = (row, name) => name ? {...row, name} : row
const seen = (row, db, lang) => ({vendor: named({id: row.npc}, vendorName(row, db, lang)), seenAt: iso(row.at), list: LISTS[row.state]})
const newestPerVendor = rows => [...new Map([...rows].reverse().map(row => [row.npc, row])).values()].reverse()

export function vendorsDetail(c, db, lang, requested, itemName, offset = 0) {
  const rows = lists(c)
  if (!rows) return unread(vendorNeeds(c))
  const section = c.sections.vendors, {files, since, more} = section.data
  const currencies = new Map((c.sections.meta?.data?.currencies ?? []).map(row => [row.id, row.name]))
  const label = (id, row) => {
    const own = row.names[id] ?? itemName(id)
    return (lang === 'en' ? englishItem(db, id, own) : own || db?.items?.[id]?.zn || db?.items?.[id]?.n) || null
  }
  const costOf = (row, [kind, id, amount]) => kind === 1 ? {...named({currency: id}, currencies.get(id)), amount}
    : {...named({item: id}, label(id, row)), amount}
  const show = (slot, row) => ({...(slot.currency ? named({currency: slot.id}, currencies.get(slot.id)) : named({id: slot.id}, label(slot.id, row))),
    ...(slot.stack > 1 ? {stack: slot.stack} : {}), ...(slot.price ? {priceCopper: slot.price} : {}),
    ...(slot.costs.length ? {cost: slot.costs.map(cost => costOf(row, cost))} : {}),
    ...(slot.stock !== null ? {stock: slot.stock} : {}), ...(slot.unusable ? {usable: false} : {}),
    ...(slot.unavailable ? {purchasable: false} : {}), ...(slot.unread ? {unread: 'price, cost, stock or usability'} : {})})
  const about = row => ({...seen(row, db, lang), slotsShown: row.total, ...(row.slots.length < row.total ? {slotsRead: row.slots.length} : {}),
    ...(row.zone ? {zone: row.zone} : {}), ...(row.map ? {mapID: row.map} : {}), ...(row.x >= 0 && row.y >= 0 ? {x: row.x / 10, y: row.y / 10} : {})})
  const skipped = files.reduce((sum, file) => sum + file[3], 0)
  const meta = {src: (section.source || 'ForeverLink') + '/vendors', as_of: iso(section.eventTime), since: iso(since),
    ...(more.length ? {leftOut: {vendorIds: more, why: 'Seen, but there was no room for their lists. Open one again to have it read.'}} : {}),
    ...(skipped ? {windowsWithoutVendor: skipped} : {}),
    note: 'Only vendors this player opened, as each window looked at seenAt. A vendor that is not here is unknown, never "does not sell". ' +
      'Only a "complete" list can show that something was missing, and only for that time and this character. ' +
      'Prices are for one stack, in copper. Without stock, supply was unlimited.'}
  const query = requested.replace(/^vendors?\.?/, '').trim()
  if (!query) {
    const vendors = newestPerVendor(rows)
    const page = vendors.slice(offset, offset + 20)
    return {status: 'known', ...meta, vendorsSeen: vendors.length, vendors: page.map(row => {
      const paid = [...new Set(row.slots.flatMap(slot => slot.costs.filter(cost => cost[0] === 1).map(cost => cost[1])))]
      return {...about(row), ...(paid.length ? {takesCurrencies: paid.slice(0, 10).map(id => named({id}, currencies.get(id)))} : {})}
    }), ...(vendors.length > offset + page.length ? {moreVendors: vendors.length - offset - page.length, nextOffset: offset + page.length} : {}),
    more: 'section vendors.<vendor, item or currency> shows the items and prices.'}
  }
  const matches = (id, ...labels) => String(id) === query || labels.some(text => text && textMatches(query, text))
  const vendors = rows.filter(row => matches(row.npc, row.name, db?.npcs?.[row.npc]?.n, db?.npcs?.[row.npc]?.zn))
  const itemMatches = (id, row) => matches(id, row.names[id], itemName(id), db?.items?.[id]?.n, db?.items?.[id]?.zn)
  const sold = rows.flatMap(row => row.slots.filter(slot => (slot.currency ? matches(slot.id, currencies.get(slot.id)) : itemMatches(slot.id, row)) ||
    slot.costs.some(([kind, id]) => kind === 1 ? matches(id, currencies.get(id)) : itemMatches(id, row))).map(slot => [slot, row]))
  if (!vendors.length && !sold.length) {
    const complete = newestPerVendor(rows.filter(row => row.state === FULL))
    return {status: 'not_found', ...meta, notOnCompleteLists: complete.slice(0, 10).map(row => seen(row, db, lang)),
      ...(complete.length > 10 ? {moreCompleteLists: complete.length - 10} : {}),
      why: 'No vendor, item or currency with this name in the lists seen. Other vendors are unknown.', needs: vendorNeeds(c)}
  }
  const page = sold.slice(offset, offset + 40)
  return {status: 'known', ...meta,
    ...(vendors.length ? {vendors: vendors.slice(0, 3).map(row => {
      const items = row.slots.slice(offset, offset + 50), left = row.slots.length - offset - items.length
      return {...about(row), items: items.map(slot => show(slot, row)), ...(left > 0 ? {moreItems: left, nextOffset: offset + items.length} : {})}
    }), ...(vendors.length > 3 ? {moreVendors: vendors.length - 3} : {})} : {}),
    ...(page.length ? {soldBy: page.map(([slot, row]) => ({...show(slot, row), ...seen(row, db, lang)})),
      ...(sold.length > offset + page.length ? {moreSold: sold.length - offset - page.length, nextOffset: offset + page.length} : {})} : {})}
}

const UNSEEN = 'Vendors that were not opened are unknown.'
// Beside a currency balance: which vendors were seen taking it.
export function currencyVendors(c, currency) {
  const rows = lists(c)
  if (!rows) return unread(vendorNeeds(c))
  const count = row => row.slots.filter(slot => slot.costs.some(([kind, id]) => kind === 1 && id === currency)).length
  const taking = newestPerVendor(rows.filter(count))
  return taking.length ? {seen: taking.slice(0, 5).map(row => ({...seen(row), itemsForIt: count(row)})),
    ...(taking.length > 5 ? {moreVendors: taking.length - 5} : {}), more: `character view detail, section vendors.${currency}`, note: UNSEEN}
    : {status: 'unknown', why: 'No vendor opened so far took it. ' + UNSEEN, needs: vendorNeeds(c)}
}

// Beside a recipe that is not learned: whether a vendor was seen selling its schematic.
export function schematicVendors(c, item, lang, db) {
  const rows = lists(c)
  if (!rows) return unread(vendorNeeds(c))
  const selling = newestPerVendor(rows.filter(row => row.slots.some(slot => !slot.currency && slot.id === item)))
  if (selling.length) return {seenSelling: selling.slice(0, 5).map(row => seen(row, db, lang)), more: `character view detail, section vendors.${item}`}
  // Only vendors with recipes or other costs are worth naming.
  const without = newestPerVendor(rows.filter(row => row.state === FULL && row.special))
  return {status: 'unknown', ...(without.length ? {notOnCompleteList: without.slice(0, 5).map(row => seen(row, db, lang))} : {}),
    ...(without.length > 5 ? {moreCompleteLists: without.length - 5} : {}),
    why: 'No list seen so far has it. ' + UNSEEN, needs: vendorNeeds(c)}
}
