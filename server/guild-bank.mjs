import {steps} from './player-steps.mjs'
// Each update replaces this character's complete observation. Never fill gaps
// from another visit, a personal bank, another member or a previous guild.
const positive = n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647
const label = s => typeof s === 'string' && s.length <= 128 && !/[\p{Cc}\p{Cf}|]|Player-\d+-[0-9a-f]+/iu.test(s)
const timestamp = t => Number.isFinite(t) && t > 0 && t < 1e11

export function guildBankData(value) {
  const {guild, viewableTabs, tabs} = value ?? {}
  if (!label(guild) || !guild.trim() || !Number.isInteger(viewableTabs) || viewableTabs > 8 ||
      !Array.isArray(tabs) || tabs.length > viewableTabs) return
  const clean = []
  let previous = 0
  for (const tab of tabs) {
    const {index, name, at, items} = tab ?? {}
    if (!positive(index) || index <= previous || index > 8 || !label(name) || !timestamp(at) ||
        !Array.isArray(items) || items.length > 98) return
    // Reject the whole read on a corrupt or duplicate slot. Filtering it could
    // manufacture a lower count or an empty tab.
    let slot = 0
    for (const row of items) {
      if (!Array.isArray(row) || row.length !== 3 || !row.every(positive) || row[2] <= slot || row[2] > 98) return
      slot = row[2]
    }
    clean.push({index, name, at, items})
    previous = index
  }
  return {guild, viewableTabs, tabs: clean}
}

export function mergeGuildBank(sections, previous) {
  const next = sections.guildbank
  const data = guildBankData(next?.data)
  if (!data || !timestamp(next.eventTime) || data.tabs.some(tab => tab.at > next.eventTime)) delete sections.guildbank
  else next.data = data
  if (previous && (!sections.guildbank || previous.eventTime > next.eventTime ||
      (previous.eventTime === next.eventTime && previous.lineTime > (next.lineTime ?? 0)))) {
    sections.guildbank = previous
  }
}

const iso = at => new Date(at * 1000).toISOString()
const age = (at, now) => at <= now ? Math.round(now - at) : null
function stamp(section, now) {
  const {guild, viewableTabs, tabs} = section.data
  // The most recent tab cannot refresh the age of stock on other tabs.
  const oldest = Math.min(...tabs.map(t => t.at))
  return {guild, status: tabs.length < viewableTabs ? 'partial' : 'known',
    capturedTabs: tabs.length, viewableTabs, src: (section.source || 'ForeverLink') + '/guildbank',
    as_of: iso(oldest), ageSeconds: age(oldest, now)}
}

export function guildBankCount(section, item, now) {
  if (!section?.data?.tabs?.length) return
  const meta = stamp(section, now)
  let count = 0
  for (const tab of section.data.tabs) {
    for (const [id, quantity] of tab.items) if (id === item) count += quantity
  }
  return {...meta, count: count || (meta.status === 'partial' ? null : 0), includedInTotal: false}
}

export function guildBankDetail(section, now, offset, names, addonVersion) {
  // Addons before 0.4.48 never record the guild bank, so opening it would capture nothing.
  const old = addonVersion && addonVersion.localeCompare('0.4.48', 'en', {numeric: true}) < 0
  // why is capped at 120 characters by the evidence layer, so the update step has its own field.
  if (!section?.data?.tabs?.length) return {status: 'unknown', count: null, items: [], as_of: null,
    why: old ? 'The loaded ForeverLink addon cannot record the guild bank.' : 'Open the guild bank and view the tabs you can access to capture shared items.' + steps('guild_bank'),
    ...(old ? {step: `The loaded ForeverLink addon is ${addonVersion}. Update it to 0.4.48 or later, restart the game, then open the guild bank and view each tab you can access.` + steps('update_addon', 'guild_bank')} : {})}
  const tabs = [], items = []
  const start = Number.isSafeInteger(offset) && offset > 0 ? offset : 0
  let count = 0
  for (const {index, name, at, items: stacks} of section.data.tabs) {
    const as_of = iso(at)
    tabs.push({index, name, as_of, ageSeconds: age(at, now)})
    for (const [id, quantity, slot] of stacks) {
      count++
      if (count <= start || items.length === 24) continue
      const title = names.name(id)
      items.push({id, count: quantity, tab: index, slot, as_of,
        name: typeof title === 'string' ? Array.from(title.slice(0, 200)).slice(0, 100).join('') : null})
    }
  }
  const end = start + items.length
  return {...stamp(section, now), tabs, items, count, truncated: end < count, ...(end < count ? {nextOffset: end} : {}),
    note: 'Shared stock in captured tabs only. Excluded from personal inventory and crafting totals.'}
}
