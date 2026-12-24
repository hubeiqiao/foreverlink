import seed from '../data/forever_news_seed.json' with {type: 'json'}
import registry from '../data/forever_content.json' with {type: 'json'}
import fishingItems from '../data/fishing-items.json' with {type: 'json'}
import {itemNameKey} from './name-catalog.mjs'
import {blockedInstance} from './forever-content.mjs'

const MINUTE = 60_000
const DAY = 1440 * MINUTE
const PERIOD = 30 * MINUTE
const USER_AGENT = 'ForeverLink/1.0 (public official-news reader)'
// earlierTopics are staff posts older than the first forum page. A cache reads them once when it is upgraded.
const regions = {
  US: {base: 'https://us.forums.blizzard.com', category: '/c/wow-forever/world-of-warcraft-forever-general-discussion/347.json',
    categoryIds: [347], seededTopics: [2403040], seedCategory: 'WoW Forever Bug Report',
    earlierTopics: [2457893, 2455660, 2452302, 2447984, 2447823, 2447585, 2446356, 2438971, 2429074, 2429007, 2419757, 2416343]},
  EU: {base: 'https://eu.forums.blizzard.com', category: '/c/wow-forever/359.json',
    categoryIds: [359, 360], seededTopics: [639885], seedCategory: 'WoW: Forever General Discussion',
    earlierTopics: [653109, 652370, 651499, 650314, 650282, 648194, 645939, 643759, 641169]},
}
export const newsRegion = region => region === 'EU' ? 'EU' : 'US'
const classes = ['warrior', 'paladin', 'hunter', 'rogue', 'priest', 'shaman', 'mage', 'warlock', 'druid']
const specs = ['affliction', 'arcane', 'arms', 'assassination', 'balance', 'beast mastery', 'combat', 'demonology',
  'destruction', 'discipline', 'elemental', 'enhancement', 'feral', 'fire', 'frost', 'fury', 'holy', 'marksmanship',
  'protection', 'restoration', 'retribution', 'shadow', 'subtlety', 'survival']
const hunterSpecs = {bm: 'beast mastery', mm: 'marksmanship', surv: 'survival'}
const professions = ['alchemy', 'blacksmithing', 'cooking', 'enchanting', 'engineering', 'first aid', 'fishing',
  'herbalism', 'jewelcrafting', 'leatherworking', 'mining', 'skinning', 'tailoring']
const entities = {...Object.fromEntries([...registry.raids, ...registry.dungeons]
  .map(row => [row.name.toLowerCase(), row.aliases.filter(alias => alias.length >= 4)])),
  ...Object.fromEntries([...classes, ...specs, ...professions].map(name => [name, []]))}
const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").trim()
const escapeRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const matchers = Object.entries(entities).map(([name, aliases]) => [name, new RegExp(
  `(?:^|[^\\p{L}\\p{N}])(?:${[name, ...aliases].map(n => escapeRegex(normalize(n))).join('|')})(?:$|[^\\p{L}\\p{N}])`, 'u')])
function tagsFor(value) {
  const text = normalize(value)
  return text ? matchers.filter(([, matcher]) => matcher.test(text)).map(([name]) => name) : []
}
const names = new Set([...registry.raids, ...registry.dungeons].flatMap(row => [row.name, ...row.aliases])
  .concat(classes, specs, professions).map(normalize))
const isName = text => names.has(normalize(text.replace(/:$/, '')))
const instances = new Set([...registry.raids, ...registry.dungeons].map(row => normalize(row.name)))
const classTags = tags => tags.filter(tag => classes.includes(tag))
const bounded = (value, max) => String(value ?? '').trim().slice(0, max)
const unique = values => [...new Set(values)]

function cleanHtml(html) {
  return html.slice(0, 180_000).replace(/<(script|style|blockquote)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    // The file name and size under an attached picture.
    .replace(/<div class="meta">[\s\S]*?<\/div>/gi, '')
}

function textLines(html) {
  const refs = {amp: '&', apos: "'", quot: '"', nbsp: ' ', lt: '<', gt: '>', rsquo: '’', ndash: '–', mdash: '—'}
  return cleanHtml(html)
    .replace(/<(?:ul|ol)\b[^>]*>|<\/(?:li|p|h[1-6]|ul|ol)>|<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ').replace(/<[^>]*>/g, '')
    .replace(/&(#(?:x[\da-f]+|\d+)|[a-z]+);/gi, (_, name) => {
      if (!name.startsWith('#')) return refs[name.toLowerCase()] ?? ' '
      const number = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1))
      return number > 0 && number <= 0x10ffff && !(number >= 0xd800 && number <= 0xdfff) ? String.fromCodePoint(number) : ' '
    }).split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean)
}

const note = text => /^developers?['’]? notes?:/i.test(text)
const isLabel = text => text.length <= 80 && !/[.!?,]$/.test(text)

// One row per change. Labels above a nested list become the row's heading, and a sentence
// keeps the points below it, so neither half of a change is lost.
export function extractChanges(html, title) {
  const rows = [], stack = []
  const titleTags = tagsFor(title)
  let headings = [], listed = false, level = 7, days = 0
  const path = () => headings.map(row => row.label)
  const add = (labels, value) => {
    const heading = bounded(labels.join(' / '), 180), text = value.length > 2000 ? value.slice(0, 1999) + '…' : value
    const above = tagsFor(heading), own = tagsFor(text)
    // A change belongs to the class it is listed under. Naming a class elsewhere does not limit who it affects.
    const scope = [classTags(above), /\bclasses\b/i.test(heading) ? classTags(own) : [], classTags(titleTags)].find(found => found.length)
    rows.push({heading, text, tags: unique([...titleTags, ...above, ...own]).slice(0, 24), ...(scope ? {classes: scope} : {})})
  }
  const flat = ({text, children}) => [text, ...children.flatMap(flat)].filter(Boolean)
  const emit = (items, labels) => {
    let current = labels
    for (const item of items) {
      const {text, children} = item, label = text.replace(/:$/, '')
      if (!text) emit(children, current)
      else if (children.length ? isLabel(text) && !children.every(row => note(row.text)) : isName(text)) {
        if (isName(text)) current = labels
        if (children.length) emit(children, [...current, label])
        else current = [...labels, label]
      } else add(current, flat(item).join(' • '))
    }
  }
  const closeItem = () => {
    const item = stack.pop()
    item.text = item.text.trim()
    stack.at(-1).children.push(item)
  }
  const closeList = () => {
    while (stack.at(-1)?.item) closeItem()
    const {children} = stack.pop() ?? {children: []}
    if (stack.length) stack.at(-1).children.push(...children)
    else emit(children, path())
    listed = true
  }
  for (const [i, chunk] of cleanHtml(String(html ?? '')).split(/(<\/?(?:[ou]l|li|h[1-6]|img)\b[^>]*>)/i).entries()) {
    if (i % 2) {
      const [, end, tag] = chunk.toLowerCase().match(/^<(\/?)(\w+)/)
      if (tag === 'img') listed = true
      else if (tag === 'li') {
        if (stack.at(-1)?.item) closeItem()
        if (!end) {
          if (!stack.length) stack.push({children: []})
          stack.push({item: true, text: '', children: []})
        }
      } else if (tag.endsWith('l')) {
        if (end) closeList()
        else stack.push({children: []})
      } else level = end ? 7 : Number(tag[1])
      continue
    }
    const lines = textLines(chunk)
    if (stack.length) {
      if (stack.at(-1).item) stack.at(-1).text += ' ' + lines.join(' ')
      continue
    }
    for (const text of lines) {
      const name = text.replace(/:$/, '')
      if (dateHeader.test(name)) {
        headings = []
        days++
      } else if (text.length <= 68 && !/[.!?,]$/.test(text)) {
        // Bold paragraphs share one level. There a class or instance belongs to the section above it.
        headings = headings.filter(row => row.level < level || (level === 7 && isName(text) && !isName(row.label)))
        headings.push({level, label: name})
      } else {
        if ((text.length >= 45 && !/^thank you\b/i.test(text)) || note(text)) add(listed ? [] : path(), text)
        continue
      }
      listed = false
    }
  }
  while (stack.length) closeList()
  // The first hotfix post repeats every daily reply below it under one old date. The replies carry the rows.
  return days > 2 ? [] : rows
}

const blue = post => post?.staff === true || post?.admin === true || post?.moderator === true ||
  [post?.primary_group_name, post?.flair_group_name].includes('blizzard-tracker')
const numberId = id => Number.isSafeInteger(id) && id > 0
const foreverTitle = title => /\b(?:(?:wow|world of warcraft)\s*:?\s+forever|forever\s+(?:hotfixes|patch notes|raids?))\b/i.test(title ?? '')
const foreverCategory = category => /\bforever\b/i.test(category ?? '')

// The first hotfix post is a running document. Parse it here because the
// journal reads the daily replies and cuts by creation time.
const dateHeader = /^(?:January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), \d{4}$/i
const marketSection = new RegExp('^(?:professions|reagents|rewards|' + professions.join('|') + ')$', 'i')
const isoDay = time => new Date(time).toISOString().slice(0, 10)
const dayFormat = /^\d{4}-\d{2}-\d{2}$/
const validDay = value => dayFormat.test(value) && Number.isFinite(Date.parse(value)) && isoDay(value) === value

function* marketNotes(html, postedAt) {
  let date = postedAt.slice(0, 10), level = 0, headings = []
  const lists = []
  // Keep list boundaries: Discourse nests profession labels in list items,
  // while the dated sections and top-level labels are often just bold paragraphs.
  const chunks = cleanHtml(html).split(/(<\/?(?:[ou]l|h[1-6])\b[^>]*>)/i)
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]
    if (i % 2) {
      if (/^<[ou]l/i.test(chunk)) lists.push('')
      else if (/^<\/[ou]l/i.test(chunk)) lists.pop()
      else level = Number(chunk[2]) || 0
      continue
    }
    const lines = textLines(chunk.replace(/\s+/g, ' ')).map(line => line.replace(/^•\s*/, '')).filter(Boolean)
    for (const [index, raw] of lines.entries()) {
      const label = raw.replace(/:$/, '')
      const header = label.match(dateHeader)
      if (header || dayFormat.test(label)) {
        if (header) {
          const parsed = new Date(label + ' 00:00:00 UTC')
          date = parsed.getUTCDate() === Number(header[1]) ? isoDay(parsed) : null
        } else date = validDay(label) ? label : null
        headings = []
        lists.fill('')
        continue
      }
      if (!date || /^developers?['’]? notes?:/i.test(raw)) continue
      const parent = index === lines.length - 1 && /^<[ou]l/i.test(chunks[i + 1])
      if (!lists.length && (level || parent || (label.length <= 68 && !/[.!?]$/.test(label)))) {
        headings = level ? headings.filter(h => h.level < level) : []
        headings.push({level, label: bounded(label, 80)})
        continue
      }
      if (lists.length && parent && label.length <= 80 && !/[.!?]$/.test(label)) {
        lists[lists.length - 1] = label
        continue
      }
      if (lists.length && professions.includes(normalize(label))) {
        // Some sibling profession labels are plain list items without a nested list.
        if (lists.length > 1) lists[lists.length - 2] = label
        else headings = [...headings.filter(h => !professions.includes(normalize(h.label))), {label, level: 0}]
        continue
      }
      const path = [...headings.map(h => h.label), ...lists.slice(0, -1)].filter(Boolean)
      if (path.length && !path.some(part => marketSection.test(part)) && !path.includes('Items')) continue
      if (raw.length > 600) continue
      const section = bounded(path.join(' / '), 180)
      const effects = parseEffects(raw)
      if (!effects.length && path.some(part => marketSection.test(part) || part === 'Items')) effects.push({kind: 'other'})
      for (const effect of effects) yield {date, section, raw, ...effect}
    }
  }
}

const ratio = (before, after) => before > 0 ? after / before : null
const seconds = (amount, unit) => Number(amount) * ({h: 3600, m: 60, s: 1})[unit[0].toLowerCase()]
function parseEffects(raw) {
  const recipe = raw.match(/^(.+?) now requires? (.+)$/i)
  if (recipe) {
    const clauses = /(?:^|,\s*(?:and )?| and )(\d+|an?) ([^(),]+?) \(was ([^()]+)\)/gi
    const changes = []
    for (const [, amount, reagent, before] of recipe[2].matchAll(clauses)) {
      const item = recipe[1]
      if (/^\d+$/.test(before) && /^\d+$/.test(amount)) {
        changes.push({kind: 'reagent_quantity', item, reagent, old: Number(before), new: Number(amount),
          ratio: ratio(Number(before), Number(amount))})
      } else if (/^an?$/i.test(amount) && !/^\d/.test(before)) {
        changes.push({kind: 'reagent_swap', item, reagent, old: before.replace(/^an? /i, ''), new: reagent})
      }
    }
    return changes
  }
  const duration = raw.match(/^(.+?) (?:now lasts?|duration (?:increased|reduced|decreased) to) (\d+) (seconds?|minutes?|hours?) \(was (\d+)(?: (seconds?|minutes?|hours?))?\)/i)
  const group = raw.match(/^(.+?) with a (\d+)[- ](second|minute|hour) duration .*?duration (?:increased|reduced|decreased) to (\d+) (seconds?|minutes?|hours?)\b/i)
  if (duration || group) {
    const [, names, amount, unit, was, oldUnit = unit] = duration ?? group
    const a = seconds(amount, unit), b = seconds(was, oldUnit)
    const [before, after] = group ? [a, b] : [b, a]
    return names.split(/, (?:and )?| and /).map(item => ({kind: 'duration', item, unit: 'seconds',
      old: before, new: after, ratio: ratio(before, after)}))
  }
  const yieldChange = raw.match(/average number of (.+?) (?:harvested|gathered|mined) per node (?:has been |is )?(increased|decreased|reduced) by (\d+(?:\.\d+)?)%/i)
  if (yieldChange) {
    const [, item, direction, percent] = yieldChange
    return [{kind: 'supply', item, ratio: 1 + (/increased/i.test(direction) ? 1 : -1) * Number(percent) / 100}]
  }
  const bonus = raw.match(/\(([^()]+)\) have an? (\d+(?:\.\d+)?)(?:[-–](\d+(?:\.\d+)?))?% chance to (?:also )?contain (\d+) bonus ([^.]+)/i)
  if (bonus) {
    const [, herbs, min, max = min, amount, bonusItem] = bonus
    return unique(herbs.split(/, (?:and )?| and /)).map(item => ({kind: 'supply', item, bonusItem,
      bonusQuantity: Number(amount), chancePercent: [Number(min), Number(max)]}))
  }
  return []
}

const journalSeed = seed.filter(row => row.changes)
const marketSeed = seed.flatMap(({urls = {}, market}) => Object.entries(urls).flatMap(([region, url]) =>
  market.flatMap(note => parseEffects(note.raw).map(effect => ({...note, ...effect, url, region})))))
const marketSeedUrls = new Set(marketSeed.map(row => row.url))

// Shared across accounts in one isolate, keyed only by the two public
// regions. Keep the journal, discovery metadata and request bindings out.
const marketMemo = new Map()
const marketTTL = 5 * MINUTE
const marketTimeout = 2_000, marketRetry = 1_000
async function marketDeadline(read, ms) {
  let timer
  try {
    return await Promise.race([read, new Promise(resolve => { timer = setTimeout(resolve, ms, 'timeout') })])
  } finally { clearTimeout(timer) }
}

export function cachedMarketNews(region, load, now = Date.now(), waitUntil) {
  if (!Object.hasOwn(regions,region)) return null
  const held = marketMemo.get(region)
  if (held && now < held.until) return held.pending ?? held.value
  // Keep prior corrections, but don't endorse new purchases during a failed refresh.
  const entry = {until:now + marketTimeout + marketRetry, value:{...held?.value, marketUnavailable:true}}
  const read = Promise.resolve().then(async () => {
    try {
      const raw = await load(region)
      const doc = typeof raw === 'string' ? JSON.parse(raw.trim() || 'null') : raw
      // Update only this attempt's entry. A late success cannot overwrite a newer refresh.
      // A missing registry or legacy journal uses bundled notes. An explicit [] supersedes them.
      entry.value = Array.isArray(doc?.market) ? {market:doc.market, marketCheckedAt:doc.marketCheckedAt} : {}
      entry.until = now + marketTTL
    } catch {
      entry.until = now + marketRetry
    }
  })
  entry.pending = marketDeadline(read, marketTimeout).then(result => {
    delete entry.pending
    // Stop waiting in the foreground, but let a slow RPC fill the memo during the retry delay.
    if (result === 'timeout') waitUntil?.(marketDeadline(read, marketRetry))
    return entry.value
  })
  marketMemo.set(region,entry)
  return entry.pending
}
export const clearMarketNewsCache = () => marketMemo.clear()

// A successful reply or a legacy topic-wide check says nothing about the
// original post. Only a refresh of its exact URL can verify a seeded note.
export function marketBasis(cache, region) {
  if (!regions[region] || cache?.marketUnavailable) return 'unavailable'
  if (!cache?.market) return 'bundled_official_notes'
  for (const seed of marketSeed) {
    if (seed.region !== region || cache.marketCheckedAt?.[seed.url]) continue
    if (cache.market.some(r => seed.url === r.url && seed.date === r.date && seed.raw === r.raw)) {
      return 'bundled_official_notes'
    }
  }
  return 'cached_official_notes'
}

function limitMarket(records, now) {
  const start = isoDay(now - 60 * DAY), end = isoDay(now)
  const seen = new Set(), rows = []
  let remaining = 96 * 1024 - 2
  // A daily blue reply often repeats the running post. Prefer the editable original.
  for (const row of records.filter(r => r.date >= start && r.date <= end).sort((a, b) =>
    b.date.localeCompare(a.date) || Number(b.url.endsWith('/1')) - Number(a.url.endsWith('/1')))) {
    const key = [row.date, row.kind, row.item ?? row.raw, row.reagent, row.bonusItem].join('\0')
    if (seen.has(key)) continue
    seen.add(key)
    remaining -= JSON.stringify(row).length + 1
    if (remaining < 0) break
    rows.push(row)
    if (rows.length === 256) break
  }
  return rows
}

// Only exact, unambiguous catalog names are evidence for a market item ID.
// Player catalogs are optional at read time and never enter shared news storage.
export function marketIds(db, itemNames) {
  const ids = new Map()
  function add(id, name) {
    const key = itemNameKey(name)
    if (!key || !numberId(Number(id))) return
    ids.set(key, ids.has(key) && ids.get(key) !== Number(id) ? null : Number(id))
  }
  for (const [id, [name]] of Object.entries(fishingItems)) add(id, name)
  for (const table of [itemNames, db?.names?.items]) {
    for (const [id, name] of Object.entries(table ?? {})) add(id, name)
  }
  for (const [id, row] of Object.entries(db?.items ?? {})) add(id, row?.n)
  for (const [id, row] of Object.entries(db?.gear?.items ?? {})) add(id, row?.[0])
  return name => ids.get(itemNameKey(name)) ?? null
}

// Pure regional read. now is epoch milliseconds, since is an inclusive UTC day.
// items accepts names or IDs on either side of a change, including replaced inputs.
export function marketChanges({cache, region = 'US', since, items, professions: jobs, db, itemNames, resolveItem, now = Date.now()} = {}) {
  const start = validDay(since) ? since : isoDay(now - 30 * DAY)
  const earliest = isoDay(now - 60 * DAY), today = isoDay(now)
  const wanted = new Set(items?.map(value => itemNameKey(String(value))))
  const skills = new Set(jobs?.map(normalize))
  const rows = (cache?.market ?? marketSeed).filter(row => row.region === region && row.date >= start &&
    row.date >= earliest && row.date <= today)
  if (!rows.length) return []
  const id = resolveItem ?? marketIds(db, itemNames)
  return rows.flatMap(row => {
    const {item = null, reagent = null, bonusItem} = row
    const replaced = row.kind === 'reagent_swap' ? row.old : null
    const names = [item, reagent, replaced, bonusItem].filter(Boolean)
    if (wanted.size && !names.some(name => {
      const itemId = id(name)
      return wanted.has(itemNameKey(name)) || (itemId !== null && wanted.has(String(itemId)))
    })) return []
    const jobs = row.section.split(' / ').map(normalize).filter(name => professions.includes(name))
    if (row.kind === 'supply' && /\bherbs\b/i.test(row.raw)) jobs.push('herbalism')
    if (skills.size && !jobs.some(name => skills.has(name))) return []
    return [{old: null, new: null, ratio: null, ...row, source: 'blizzard-forums', as_of: row.date,
      item, itemId: id(item), reagent, reagentId: id(reagent), professions: unique(jobs),
      ...(replaced ? {oldReagentId: id(replaced)} : {}), ...(bonusItem ? {bonusItemId: id(bonusItem)} : {})}]
  })
}

// total marks a post that was read in full. Older caches hold a short excerpt without it.
function storedChanges(rows) {
  let remaining = 64 * 1024
  const changes = rows.filter(row => (remaining -= row.text.length + row.heading.length) >= 0)
  return {changes, total: rows.length}
}

export function parseTopic(doc, {base, categoryIds, seededTopics}, category = '') {
  const id = doc?.id
  if (!numberId(id) || !(foreverTitle(doc.title) || categoryIds.includes(doc.category_id) || seededTopics.includes(id))) return []
  const title = bounded(textLines(String(doc.title ?? ''))[0], 180)
  if (!title) return []
  return (doc.post_stream?.posts ?? []).filter(post => blue(post) && numberId(post.post_number) && Number.isFinite(Date.parse(post.created_at)))
    .map(post => ({title, url: `${base}/en/wow/t/${id}/${post.post_number}`, author_role: 'blue',
      posted_at: new Date(post.created_at).toISOString(), category: bounded(category || 'WoW: Forever', 100),
      ...storedChanges(extractChanges(post.cooked, title)),
      market: Array.from(marketNotes(String(post.cooked ?? ''), new Date(post.created_at).toISOString()))}))
}

function robotsAllows(source, path) {
  const rules = []
  let agents = [], lastRule = false
  for (const record of source.split(/\r?\n/)) {
    const [, field, data] = record.replace(/#.*/, '').trim().match(/^([^:]+):\s*(.*)$/) ?? []
    const name = field?.toLowerCase()
    if (name === 'user-agent') {
      if (lastRule) agents = []
      agents.push(data.toLowerCase())
      lastRule = false
    } else if (name === 'allow' || name === 'disallow') {
      lastRule = true
      if (!data) continue
      const specificity = agents.filter(a => a !== '*' && USER_AGENT.toLowerCase().startsWith(a)).reduce((max, a) => Math.max(max, a.length), -1)
      if (specificity >= 0 || agents.includes('*')) rules.push({data, specificity, allow: name === 'allow'})
    }
  }
  const specificity = Math.max(-1, ...rules.map(row => row.specificity))
  const match = rules.filter(row => row.specificity === specificity && new RegExp('^' +
    row.data.replace(/\$$/, '').split('*').map(escapeRegex).join('.*') + (row.data.endsWith('$') ? '$' : '')).test(path))
    .sort((a, b) => b.data.length - a.data.length || Number(b.allow) - Number(a.allow))[0]
  return match?.allow ?? true
}

async function boundedBody(response, max) {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let text = '', bytes = 0
  try {
    for (;;) {
      const {done, value} = await reader.read()
      if (done) return text + decoder.decode()
      bytes += value.length
      if (bytes > max) return null
      text += decoder.decode(value, {stream: true})
    }
  } finally {
    await reader.cancel()
  }
}

function limitPosts(posts, now) {
  // Hosted storage keeps the regional document in one value of at most 2 MB.
  let remaining = 768 * 1024
  return [...new Map(posts.filter(row => {
    const time = Date.parse(row.posted_at)
    return time >= now - 60 * DAY && time <= now
  }).map(row => [row.url, row])).values()].sort((a, b) => b.posted_at.localeCompare(a.posted_at)).slice(0, 200)
    .map(row => (remaining -= JSON.stringify(row).length) >= 0 ? row : {...row, changes: [], total: row.total ?? row.changes.length})
}

export async function refreshNews({region, state = {}, save, fetcher = fetch, now = Date.now()}) {
  const config = regions[newsRegion(region)]
  const endpoints = {...state.endpoints}
  // An older cache may have validators for a document we never parsed or saved in full.
  const upgrade = !state.market || !state.fullPosts
  if (upgrade) for (const path of Object.keys(endpoints)) {
    if (/\/t\/\d+(?:\.json$|\/posts\.json\?)/.test(path)) endpoints[path] = {attemptedAt: endpoints[path].attemptedAt}
  }
  // Keep the large, stable prefix ahead of changing endpoint metadata so the
  // Durable Object can reuse unchanged chunks on each attempt checkpoint.
  const {market = marketSeed.filter(row => row.region === newsRegion(region)), ...priorState} = state
  const cache = {market: limitMarket(market, now), posts: [], ...priorState, fullPosts: true, endpoints,
    marketCheckedAt:{...state.marketCheckedAt}}
  cache.posts = limitPosts(state.posts ?? [], now)
  const get = async (path, unchanged = null) => {
    // Validators and cooldowns for one batch of post IDs cannot cover a different batch.
    const endpoint = path.includes('/posts.json?') ? path : path.split('?')[0]
    const prior = endpoints[endpoint] ?? {}
    if (now < (cache.blockedUntil ?? 0) || now - (prior.attemptedAt ?? -Infinity) < PERIOD ||
        (path !== '/robots.txt' && !robotsAllows(cache.robots ?? '', path))) return null
    endpoints[endpoint] = {...prior, attemptedAt: now}
    await save(cache)
    try {
      const headers = {'User-Agent': USER_AGENT, Accept: path === '/robots.txt' ? 'text/plain' : 'application/json'}
      if (!prior.nextPost && prior.etag) headers['If-None-Match'] = prior.etag
      if (!prior.nextPost && prior.modified) headers['If-Modified-Since'] = prior.modified
      const response = await fetcher(config.base + path, {headers, redirect: 'error', signal: AbortSignal.timeout(6000)})
      if (response.status === 304) return unchanged
      if (response.status === 429) {
        const retry = response.headers.get('Retry-After')
        const duration = /^\d+$/.test(retry ?? '') ? Number(retry) * 1000 : Date.parse(retry) - now
        cache.blockedUntil = now + Math.max(PERIOD, Number.isFinite(duration) ? duration : 2 * PERIOD)
        await save(cache)
      }
      if (path === '/robots.txt' && response.status === 404) return ''
      if (!response.ok) {
        await response.body?.cancel()
        return null
      }
      const text = await boundedBody(response, path === '/robots.txt' ? 64_000 : 2_000_000)
      if (text === null) return null
      const body = path === '/robots.txt' ? text : JSON.parse(text)
      endpoints[endpoint] = {attemptedAt: now, etag: response.headers.get('ETag'), modified: response.headers.get('Last-Modified')}
      return body
    } catch {
      return null
    }
  }
  // Topics take turns, so one round of eight per period has to be counted here and not per topic.
  const due = now - (endpoints['/en/wow' + config.category]?.attemptedAt ?? -Infinity) >= PERIOD
  const robots = await get('/robots.txt')
  if (typeof robots === 'string') cache.robots = robots
  if (cache.robots !== undefined && !(now < (cache.blockedUntil ?? 0))) {
    const discovered = new Map()
    for (const id of config.seededTopics) discovered.set(id, config.seedCategory)
    const listings = [
      ['/groups/blizzard-tracker/posts.json', body => (body?.posts ?? []).filter(post =>
        foreverTitle(post.topic_title ?? post.topic?.title) || foreverCategory(post.category_name) ||
        config.categoryIds.includes(post.category_id ?? post.topic?.category_id)).map(post => ({
          id: post.topic_id ?? post.topic?.id, category: post.category_name,
        }))],
      ['/search.json?q=Forever%20Hotfixes', body => (body?.topics ?? []).filter(topic => foreverTitle(topic.title))],
      // robots.txt closes the two listings above, so staff topics are found by their author here.
      [config.category, body => {
        const staff = new Set((body?.users ?? []).filter(user => blue(user) || user.primary_group_name === 'community-manager').map(user => user.id))
        return (body?.topic_list?.topics ?? []).filter(topic => topic.posters?.some(poster => staff.has(poster.user_id)) &&
          Date.parse(topic.created_at) >= now - 60 * DAY && !/podcast/i.test(topic.title ?? ''))
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
      }],
    ]
    for (const [path, topics] of listings) for (const topic of topics(await get('/en/wow' + path)).slice(0, 6)) {
      if (numberId(topic.id) && !discovered.has(topic.id)) discovered.set(topic.id, topic.category ?? 'WoW: Forever')
    }
    // Remember IDs even when discovery returns 304, so updated topic posts can still be fetched.
    const earlier = [...cache.topics ?? [], ...(upgrade ? config.earlierTopics.map(id => [id, 'WoW: Forever']) : [])]
      .filter(([id]) => !discovered.has(id))
    const attempted = ([id]) => endpoints[`/en/wow/t/${id}.json`]?.attemptedAt ?? 0
    // Read the least recently read topics next, so every remembered topic gets its turn.
    cache.topics = [...discovered, ...[...new Map(earlier)].sort((a, b) => attempted(a) - attempted(b))].slice(0, 16)
    // One 20-ID page per topic plus at most two extra pages per region per tick.
    let extraPages = 2
    for (const [id, category] of due ? cache.topics.slice(0, 8) : []) {
      if (!numberId(id)) continue
      const path = `/en/wow/t/${id}.json`
      const {nextPost, lastPost} = endpoints[path] ?? {}
      const topic = await get(path)
      if (topic?.id === id && Array.isArray(topic.post_stream?.posts)) {
        const first = topic.post_stream.posts
        const accept = posts => {
          const page = {...topic, post_stream: {posts}}
          const parsed = parseTopic(page, config, category)
          const replaced = new Set(parsed.map(row => row.url))
          for (const url of replaced) if (marketSeedUrls.has(url)) cache.marketCheckedAt[url] = now
          const market = parsed.flatMap(({url, market}) => market.map(row => ({...row, url, region: newsRegion(region)})))
          cache.market = limitMarket([...cache.market.filter(row => !replaced.has(row.url)), ...market], now)
          cache.posts = limitPosts([...cache.posts, ...parsed.map(({market, ...post}) => post)], now)
        }
        accept(first)
        cache.checkedAt = now
        const included = new Set(first.map(post => post.id))
        const stream = Array.isArray(topic.post_stream.stream) ? topic.post_stream.stream : []
        const missing = unique(stream.filter(n => numberId(n) && !included.has(n)))
        const resume = missing.indexOf(nextPost)
        let end = resume < 0 ? missing.length : resume + 1
        // A failed or deferred page needs the stream again even when the topic has not changed.
        for (let page = 0; end; page++) {
          endpoints[path].nextPost = missing[end - 1]
          endpoints[path].lastPost = lastPost ?? missing.at(-1)
          if (page && !extraPages) break
          if (page) extraPages--
          const batch = missing.slice(Math.max(0, end - 20), end)
          const query = new URLSearchParams(batch.map(n => ['post_ids[]', String(n)]))
          const tail = await get(`/en/wow/t/${id}/posts.json?${query}`, {post_stream: {posts: []}})
          if (!Array.isArray(tail?.post_stream?.posts)) break
          accept(tail.post_stream.posts.filter(post => batch.includes(post.id)))
          end -= batch.length
        }
        if (!end) {
          delete endpoints[path].nextPost
          delete endpoints[path].lastPost
          // Check for replies appended during a multi-tick backfill.
          if (lastPost && lastPost !== missing.at(-1)) endpoints[path] = {attemptedAt: now}
        }
      }
    }
  }
  const keep = new Set(['/robots.txt', '/en/wow/groups/blizzard-tracker/posts.json',
    '/en/wow/search.json', '/en/wow' + config.category,
    ...(cache.topics ?? []).map(([id]) => `/en/wow/t/${id}.json`)])
  // Keep recently fetched evicted topics until their rate limit expires.
  cache.endpoints = Object.fromEntries(Object.entries(endpoints).filter(([path, value]) =>
    keep.has(path) || now - value.attemptedAt < PERIOD))
  await save(cache)
  return cache
}

const encoder = new TextEncoder()
const bytes = value => encoder.encode(JSON.stringify(value)).length + 1

// Take whole rows, always for the post that has the least text so far. Within a post the player's
// own rows come first, then one row per section in turn, then closing remarks.
function shareRows(posts, budget) {
  const queues = posts.map(({rows, own}) => {
    const sections = Map.groupBy(rows, row => own(row) ? 'own' : row.heading ? '/' + row.heading : 'remarks')
    const {own: mine = [], remarks = [], ...rest} = Object.fromEntries(sections)
    const lists = Object.values(rest), turns = Math.max(0, ...lists.map(list => list.length))
    return [...mine, ...Array.from({length: turns}, (_, i) => lists.flatMap(list => list.slice(i, i + 1))).flat(), ...remarks]
  })
  const used = posts.map(() => 0), headings = posts.map(() => new Set()), kept = new Set(), seen = new Set()
  for (;;) {
    let i = -1
    for (const n of queues.keys()) if (queues[n].length && (i < 0 || used[n] < used[i])) i = n
    if (i < 0) break
    const row = queues[i].shift()
    // Announcements and daily notes often repeat a change. Show it once.
    const key = row.heading.split(' / ').at(-1) + '\n' + row.text
    const size = bytes(row.text) + (headings[i].has(row.heading) ? 0 : bytes(row.heading) + 40)
    if (seen.has(key) || size > budget) continue
    seen.add(key)
    headings[i].add(row.heading)
    kept.add(row)
    used[i] += size
    budget -= size
  }
  return kept
}

export function relevantNews(cache, snapshot, live, id, now, {since, instance, spec, search, limit = 3, budget = 3000} = {}) {
  const char = snapshot?.characters?.find(row => row.id === id)
  const state = live?.characters?.[id]
  const job = normalize(state?.sections?.player?.data?.class ?? char?.job)
  const learned = [...Object.keys(state?.recipes ?? {}), ...Object.keys(char?.savedRecipes?.professions ?? {}),
    ...(state?.sections?.skills?.data?.skills ?? []).map(row => row.name)]
  const target = tagsFor(instance)
  const wants = new Set([job, ...learned.flatMap(tagsFor), ...target, ...tagsFor(hunterSpecs[spec] ?? spec),
    ...(snapshot?.goals?.raid_dates ?? []).flatMap(row => tagsFor(row?.instance))].filter(Boolean))
  const date = typeof since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(since) ? Date.parse(since) : NaN
  const start = Math.max(now * 1000 - 60 * DAY, Number.isFinite(date) ? Math.min(date, now * 1000) : now * 1000 - 7 * DAY)
  const feed = limitPosts([...journalSeed, ...(cache?.posts ?? [])], now * 1000)
  const own = row => row.tags.some(tag => wants.has(tag))
  const term = typeof search === 'string' ? normalize(search).replace(/s$/, '') : ''
  const matches = term ? new RegExp(`(?:^|[^\\p{L}])${escapeRegex(term)}s?(?:$|[^\\p{L}])`, 'u') : /^/
  // Everything counts except other classes, content that is not in Forever and, for one instance, the other instances.
  const applies = row => {
    const jobs = row.classes ?? classTags(row.tags)
    const places = row.tags.filter(tag => instances.has(tag))
    return (!jobs.length || jobs.includes(job)) && !blockedInstance(row.text) && !blockedInstance(row.heading) &&
      matches.test(normalize(row.heading + ' ' + row.text)) && (!target.length || !places.length || places.some(tag => target.includes(tag)))
  }
  const posts = feed.filter(post => Date.parse(post.posted_at) >= start && !blockedInstance(post.title) && (post.total ?? post.changes.length))
    .map(post => ({post, own, rows: post.changes.map(row => ({heading: '', ...row})).filter(applies)})).filter(({rows}) => !term || rows.length)
  const shown = posts.filter(({rows}) => rows.length).sort((a, b) => Number(b.rows.some(own)) - Number(a.rows.some(own))).slice(0, limit)
  // A post costs its own fields and link too, which the response repeats as evidence.
  const kept = shareRows(shown, budget - shown.reduce((sum, {post: {changes, ...post}}) => sum + bytes(post) + 230, 0))
  const changes = [], more = []
  for (const {post: {changes: all, total, ...post}, rows} of posts) {
    const visible = rows.filter(row => kept.has(row)), omitted = (total ?? all.length) - visible.length
    if (!visible.length) {
      more.push({title: post.title, url: post.url, posted_at: post.posted_at, omitted})
      continue
    }
    // One line per change under a shared heading. The response shortens strings above 2,048 characters.
    const groups = []
    for (const {heading, text, tags} of visible) {
      const mine = tags.filter(tag => wants.has(tag)), last = groups.at(-1)
      if (last?.heading === heading && last.text.length + text.length < 2000) {
        last.text += '\n' + text
        if (mine.length) last.tags = unique([...last.tags ?? [], ...mine])
      } else groups.push({heading, text, ...(mine.length ? {tags: mine} : {})})
    }
    changes.push({...post, changes: groups, ...(omitted ? {omitted} : {}),
      ...(total == null ? {excerpt: 'Only part of this post is saved. Open its link for the rest.'} : {})})
  }
  return {since: new Date(start).toISOString().slice(0, 10), changes,
    ...(more.length ? {morePosts: more.slice(0, 12), ...(more.length > 12 ? {morePostsCount: more.length} : {})} : {}),
    ...(more.length || changes.some(post => post.omitted) ? {omittedHint:
      'omitted counts changes left out for length or for other classes. Pass search with one word, such as flask, to read only matching changes, or open the link.'} : {})}
}
