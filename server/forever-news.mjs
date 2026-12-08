import seed from '../data/forever_news_seed.json' with {type: 'json'}
import registry from '../data/forever_content.json' with {type: 'json'}
import {blockedInstance} from './forever-content.mjs'

const MINUTE = 60_000
const DAY = 1440 * MINUTE
const PERIOD = 30 * MINUTE
const USER_AGENT = 'ForeverLink/1.0 (public official-news reader)'
const regions = {
  US: {base: 'https://us.forums.blizzard.com', category: '/c/wow-forever/world-of-warcraft-forever-general-discussion/347.json',
    categoryIds: [347], seededTopics: [2403040]},
  EU: {base: 'https://eu.forums.blizzard.com', category: '/c/wow-forever/359.json', categoryIds: [359], seededTopics: []},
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

function textLines(html) {
  const refs = {amp: '&', apos: "'", quot: '"', nbsp: ' ', lt: '<', gt: '>', rsquo: '’', ndash: '–', mdash: '—'}
  return html.slice(0, 180_000).replace(/<(script|style|blockquote)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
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

export function parseTopic(doc, {base, categoryIds, seededTopics}, category = '') {
  const id = doc?.id
  if (!numberId(id) || !(foreverTitle(doc.title) || categoryIds.includes(doc.category_id) || seededTopics.includes(id))) return []
  const title = bounded(textLines(String(doc.title ?? ''))[0], 180)
  if (!title) return []
  return (doc.post_stream?.posts ?? []).filter(post => blue(post) && numberId(post.post_number) && Number.isFinite(Date.parse(post.created_at)))
    .map(post => ({title, url: `${base}/en/wow/t/${id}/${post.post_number}`, author_role: 'blue',
      posted_at: new Date(post.created_at).toISOString(), category: bounded(category || 'WoW: Forever', 100),
      changes: extractChanges(post.cooked, title)}))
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
  // A failed response keeps previously parsed extracts, never page bodies.
  const cache = {...state, endpoints, posts: limitPosts(state.posts ?? [], now)}
  const get = async path => {
    const endpoint = path.split('?')[0]
    const prior = endpoints[endpoint] ?? {}
    if (now < (cache.blockedUntil ?? 0) || now - (prior.attemptedAt ?? -Infinity) < PERIOD ||
        (path !== '/robots.txt' && !robotsAllows(cache.robots ?? '', path))) return null
    endpoints[endpoint] = {...prior, attemptedAt: now}
    await save(cache)
    try {
      const headers = {'User-Agent': USER_AGENT, Accept: path === '/robots.txt' ? 'text/plain' : 'application/json'}
      if (prior.etag) headers['If-None-Match'] = prior.etag
      if (prior.modified) headers['If-Modified-Since'] = prior.modified
      const response = await fetcher(config.base + path, {headers, redirect: 'error', signal: AbortSignal.timeout(6000)})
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
    for (const id of config.seededTopics) discovered.set(id, 'WoW Forever Bug Report')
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
    for (const [id, category] of cache.topics.slice(0, 8)) {
      if (!numberId(id)) continue
      const topic = await get(`/en/wow/t/${id}.json`)
      if (topic) {
        const first = topic.post_stream?.posts ?? []
        const included = new Set(first.map(post => post.id))
        const latest = (topic.post_stream?.stream ?? []).slice(-20).filter(id => numberId(id) && !included.has(id))
        if (latest.length) {
          const query = new URLSearchParams(latest.map(id => ['post_ids[]', String(id)]))
          const tail = await get(`/en/wow/t/${id}/posts.json?${query}`)
          topic.post_stream.posts = [...first, ...(tail?.post_stream?.posts ?? [])]
        }
        cache.posts = limitPosts([...cache.posts, ...parseTopic(topic, config, category)], now)
        cache.checkedAt = now
      }
    }
  }
  const keep = new Set(['/robots.txt', '/en/wow/groups/blizzard-tracker/posts.json',
    '/en/wow/search.json', '/en/wow' + config.category,
    ...(cache.topics ?? []).flatMap(([id]) => [`/en/wow/t/${id}.json`, `/en/wow/t/${id}/posts.json`])])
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
  const feed = limitPosts([...(cache?.posts ?? []), ...seed], now * 1000)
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
