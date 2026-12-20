import seed from '../data/forever_news_seed.json' with {type: 'json'}
import registry from '../data/forever_content.json' with {type: 'json'}
import fishingItems from '../data/fishing-items.json' with {type: 'json'}
import {itemNameKey} from './name-catalog.mjs'
import {blockedInstance} from './forever-content.mjs'

const MINUTE = 60_000
const DAY = 1440 * MINUTE
const PERIOD = 30 * MINUTE
const USER_AGENT = 'ForeverLink/1.0 (public official-news reader)'
const regions = {
  US: {base: 'https://us.forums.blizzard.com', category: '/c/wow-forever/world-of-warcraft-forever-general-discussion/347.json',
    categoryIds: [347], seededTopics: [2403040], seedCategory: 'WoW Forever Bug Report'},
  EU: {base: 'https://eu.forums.blizzard.com', category: '/c/wow-forever/359.json',
    categoryIds: [359, 360], seededTopics: [639885], seedCategory: 'WoW: Forever General Discussion'},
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
const tagsFor = text => matchers.filter(([, matcher]) => matcher.test(normalize(text))).map(([name]) => name)
const bounded = (value, max) => String(value ?? '').trim().slice(0, max)
const unique = values => [...new Set(values)]

function cleanHtml(html) {
  return html.slice(0, 180_000).replace(/<(script|style|blockquote)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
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

export function extractChanges(html, title) {
  let heading = '', groups = []
  const paragraphs = []
  const titleTags = tagsFor(title)
  let patchTopic = ''
  for (const line of textLines(String(html ?? ''))) {
    const bullet = line.startsWith('• ')
    const text = bullet ? line.slice(2) : line
    if (!text) continue
    const label = normalize(text.replace(/:$/, ''))
    const tags = tagsFor(label)
    if (/^(classes|dungeons(?: and raids)?|raids|professions|quests|items|pvp)$/.test(label)) {
      heading = patchTopic = text
      continue
    }
    if (text.length <= 68 && ((!bullet && !/[.!?]/.test(text.slice(-1))) || tags.includes(label))) {
      if (tags.length || !bullet) heading = bounded(text.replace(/:$/, ''), 68)
      if (!bullet || tags.includes(label)) continue
    }
    if (!bullet || /^developers?' notes?:/i.test(text)) {
      if (!bullet && text.length >= 45 && paragraphs.length < 2) paragraphs.push(text)
      continue
    }
    const section = heading === patchTopic || !patchTopic ? heading : [patchTopic, heading].filter(Boolean).join(' / ')
    let group = groups.find(row => row.heading === section)
    if (!group) {
      group = {heading: section, rows: []}
      groups.push(group)
    }
    group.rows.push({text: bounded(text, 170), tags: unique([...titleTags, ...tagsFor(heading), ...tags]).slice(0, 24)})
  }
  if (!groups.length) return paragraphs.map(text => ({
    heading: '', text: bounded(text, 120), tags: unique([...titleTags, ...tagsFor(text)]),
  }))
  // Round-robin sections so one long class section cannot consume the whole excerpt.
  const changes = []
  let remaining = 400
  while (groups.length && remaining >= 16) {
    for (const group of groups) {
      if (remaining < 16) break
      const row = group.rows.shift()
      const headingText = bounded(group.heading, Math.min(68, Math.floor(remaining / 3)))
      const max = Math.min(row.text.length, remaining - headingText.length)
      const text = row.text.length > max ? row.text.slice(0, max - 1).trimEnd() + '…' : row.text
      changes.push({heading: headingText, text, tags: row.tags})
      remaining -= text.length + headingText.length
    }
    groups = groups.filter(group => group.rows.length)
  }
  return changes
}

const blue = post => post?.staff === true || post?.admin === true || post?.moderator === true ||
  [post?.primary_group_name, post?.flair_group_name].includes('blizzard-tracker')
const numberId = id => Number.isSafeInteger(id) && id > 0
const foreverTitle = title => /\b(?:(?:wow|world of warcraft)\s*:?\s+forever|forever\s+(?:hotfixes|patch notes|raids?))\b/i.test(title ?? '')
const foreverCategory = category => /\bforever\b/i.test(category ?? '')

// The first hotfix post is a running document. Parse it before the journal's
// 400-character excerpt and creation-time cutoff discard most of its history.
const dateHeader = /^(?:January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), \d{4}$/i
const marketSection = new RegExp('^(?:professions|reagents|' + professions.join('|') + ')$', 'i')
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

export function parseTopic(doc, {base, categoryIds, seededTopics}, category = '') {
  const id = doc?.id
  if (!numberId(id) || !(foreverTitle(doc.title) || categoryIds.includes(doc.category_id) || seededTopics.includes(id))) return []
  const title = bounded(textLines(String(doc.title ?? ''))[0], 180)
  if (!title) return []
  return (doc.post_stream?.posts ?? []).filter(post => blue(post) && numberId(post.post_number) && Number.isFinite(Date.parse(post.created_at)))
    .map(post => ({title, url: `${base}/en/wow/t/${id}/${post.post_number}`, author_role: 'blue',
      posted_at: new Date(post.created_at).toISOString(), category: bounded(category || 'WoW: Forever', 100),
      changes: extractChanges(post.cooked, title),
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

const limitPosts = (posts, now) => [...new Map(posts.filter(row => {
  const time = Date.parse(row.posted_at)
  return time >= now - 60 * DAY && time <= now
}).map(row => [row.url, row])).values()].sort((a, b) => b.posted_at.localeCompare(a.posted_at)).slice(0, 200)

export async function refreshNews({region, state = {}, save, fetcher = fetch, now = Date.now()}) {
  const config = regions[newsRegion(region)]
  const endpoints = {...state.endpoints}
  // A journal-only cache may have validators for a document we never parsed in full.
  if (!state.market) for (const path of Object.keys(endpoints)) {
    if (/\/t\/\d+\.json$/.test(path)) endpoints[path] = {attemptedAt: endpoints[path].attemptedAt}
  }
  // Keep the large, stable prefix ahead of changing endpoint metadata so the
  // Durable Object can reuse unchanged chunks on each attempt checkpoint.
  const {market = marketSeed.filter(row => row.region === newsRegion(region)), ...priorState} = state
  const cache = {market: limitMarket(market, now), ...priorState, endpoints, posts: limitPosts(state.posts ?? [], now),
    marketCheckedAt:{...state.marketCheckedAt}}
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
      [config.category, body => (body?.topic_list?.topics ?? []).filter(topic =>
        /hotfix|tuning|patch|launch|raid|attunement|lockout/i.test(topic.title ?? ''))],
    ]
    for (const [path, topics] of listings) for (const topic of topics(await get('/en/wow' + path)).slice(0, 6)) {
      if (numberId(topic.id) && !discovered.has(topic.id)) discovered.set(topic.id, topic.category ?? 'WoW: Forever')
    }
    // Remember IDs even when discovery returns 304, so updated topic posts can still be fetched.
    cache.topics = [...discovered, ...(cache.topics ?? []).filter(([id]) => !discovered.has(id))].slice(0, 16)
    // One 20-ID page per topic plus at most two extra pages per region per tick.
    let extraPages = 2
    for (const [id, category] of cache.topics.slice(0, 8)) {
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

export function relevantNews(cache, snapshot, live, id, now, {since, instance, spec, limit = 3} = {}) {
  const char = snapshot?.characters?.find(row => row.id === id)
  const state = live?.characters?.[id]
  const job = normalize(state?.sections?.player?.data?.class ?? char?.job)
  const learned = [...Object.keys(state?.recipes ?? {}), ...Object.keys(char?.savedRecipes?.professions ?? {}),
    ...(state?.sections?.skills?.data?.skills ?? []).map(row => row.name)]
  const wants = new Set([job, ...learned.flatMap(tagsFor), ...tagsFor(instance), ...tagsFor(hunterSpecs[spec] ?? spec),
    ...(snapshot?.goals?.raid_dates ?? []).flatMap(row => tagsFor(row?.instance))].filter(Boolean))
  const date = typeof since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(since) ? Date.parse(since) : NaN
  const start = Math.max(now * 1000 - 60 * DAY, Number.isFinite(date) ? Math.min(date, now * 1000) : now * 1000 - 7 * DAY)
  const feed = limitPosts([...(cache?.posts ?? []), ...journalSeed], now * 1000)
  const globalInstances = new Set([...registry.raids, ...registry.dungeons].filter(row => row.status === 'confirmed')
    .map(row => normalize(row.name)))
  const changes = feed.filter(row => Date.parse(row.posted_at) >= start).flatMap(row => {
    if (blockedInstance(row.title)) return []
    const matching = row.changes.filter(change => !blockedInstance(change.text) && !blockedInstance(change.heading) &&
      change.tags.some(tag => wants.has(tag) ||
      (!instance && globalInstances.has(tag))))
    if (!matching.length) return []
    return [{...row, changes: matching, tags: unique(matching.flatMap(change => change.tags))}]
  }).slice(0, limit)
  return {since: new Date(start).toISOString().slice(0, 10), changes}
}
