import assert from 'node:assert/strict'
import {extractChanges, parseTopic, refreshNews, relevantNews} from '../server/forever-news.mjs'
import {executeTool} from '../server/tool-query.mjs'
import {buildToolResult, evidenceFor} from '../server/evidence.mjs'

const now = Date.parse('2026-12-20T12:00:00Z')
const base = 'https://us.forums.blizzard.com'
const config = {base, categoryIds: [347], seededTopics: []}
const list = (...rows) => '<ul>' + rows.map(row => '<li>' + row + '</li>').join('\n') + '</ul>'
const label = (name, ...rows) => `<strong>${name}</strong>\n` + list(...rows)
const staff = (n, cooked, day = '2026-12-18') => ({id: 1000 + n, post_number: n, staff: true, created_at: day + 'T20:00:00Z', cooked})
const topic = (id, title, ...posts) => ({id, title, category_id: 347, post_stream: {stream: posts.map(p => p.id), posts}})
const player = (job, recipes = {}) => ({currentCharacter: 'p', characters: {p: {recipes, sections: {player: {eventTime: now / 1000, data: {class: job}}}}}})
const read = (posts, job = 'MAGE', args = {}, recipes) => relevantNews({posts}, null, player(job, recipes), 'p', now / 1000,
  {since: '2026-12-10', limit: 12, budget: 16_500, ...args})
const parse = (...args) => parseTopic(topic(...args), config).map(({market, ...post}) => post)
const lines = post => post.changes.flatMap(row => row.text.split('\n'))
const texts = result => result.changes.flatMap(lines)

// Rows stay whole, and a nested row keeps every label above it.
const long = 'Cooldown reduced to 40 seconds, and the area it covers grows with each rank. '.repeat(5).trim()
const nested = extractChanges('<p><strong>Dungeons and Raids</strong></p>' + list(
  label('The Barrow Deeps', 'All enemies deal less damage.', label('Test Warden', 'Health reduced by 20%.', long)),
  label('Hyjal Summit', label('Test Ancient', 'Now resets when players leave.'))), 'Forever Hotfixes')
assert.deepEqual(nested.map(row => [row.heading, row.text]), [
  ['Dungeons and Raids / The Barrow Deeps', 'All enemies deal less damage.'],
  ['Dungeons and Raids / The Barrow Deeps / Test Warden', 'Health reduced by 20%.'],
  ['Dungeons and Raids / The Barrow Deeps / Test Warden', long],
  ['Dungeons and Raids / Hyjal Summit / Test Ancient', 'Now resets when players leave.'],
])
// A sentence and the points below it are one change, developer notes included.
const mounts = extractChanges('<p>Mounts</p>' + list('Riding is now free for two classes.\n' + list('Trainer One', 'Trainer Two'),
  'Test talent bonus increased by 74%.' + list('<em>Developers’ notes: 600 at max level (was 345).</em>')), '')
assert.deepEqual(mounts.map(row => row.text), ['Riding is now free for two classes. • Trainer One • Trainer Two',
  'Test talent bonus increased by 74%. • Developers’ notes: 600 at max level (was 345).'])
// A label without its own list names the rows after it and never becomes a change.
assert.deepEqual(extractChanges('<p>Professions</p>' + list('Alchemy', 'Flasks need fewer herbs.'), '').map(row => [row.heading, row.text]),
  [['Professions / Alchemy', 'Flasks need fewer herbs.']])
// The running post repeats its daily replies, so its rows are not stored twice.
assert.deepEqual(extractChanges(['16', '17', '18'].map(day => `<p>December ${day}, 2026</p>` + list('Fixed.')).join(''), ''), [])
// Unrelated sections do not inherit the one before them. A class under Classes does.
assert.deepEqual(extractChanges('<p>Classes</p><p><strong>Shaman</strong></p>' + list('Totem fixed.') + '<p><strong>Mage</strong></p>' +
  list('Blink fixed.') + '<p>Camping</p>' + list('Tents fixed.'), '').map(row => row.heading),
  ['Classes / Shaman', 'Classes / Mage', 'Camping'])

const consumables = parse(9001, 'Consumable adjustments are live', staff(1,
  '<p>We watched how much raid nights cost and made these changes to help everyone prepare.</p><p><strong>Professions</strong></p>' +
  list(label('Alchemy', 'All stat Elixirs now last 1 hour.', ...Array.from({length: 30}, (_, i) => `Test Flask ${i} now requires 20 Herbs (was 30).`))) +
  '<p><strong>Rewards</strong></p>' + list(label('Test Supply Crate', 'Now holds more herbs.', 'Flasking and flaskets are fixture words.'))))
const letter = parse(9002, 'A letter from the team', staff(1, '<p>Greetings!</p><p>Large changes will be less frequent from now on, and we will share plans next year.</p>'))
const items = parse(9003, 'Raid items update', staff(1, '<p>Most drops from the new raids will be improved on Monday, December 14.</p>'))
const classes = parse(9004, 'Hotfixes', staff(1, '<p>Classes</p>' + list('Diminishing returns fixed for all players.',
  label('Mage', label('Arcane', 'Arcane fixture fixed.')), label('Warrior', 'Warrior fixture fixed.', 'Second warrior fixture fixed.')) +
  '<p>Quests</p>' + list('Expert writs now give 225 reputation (was 125).')))
const posts = [...consumables, ...letter, ...items, ...classes]

// Reward changes reach the price notes as well as the journal.
assert.deepEqual(parseTopic(topic(9007, 'Rewards', staff(1, '<p><strong>Rewards</strong></p>' + list(label('Test Supply Crate', 'Now contains Test Rune.')))), config)[0]
  .market.map(row => [row.kind, row.section, row.raw]), [['other', 'Rewards / Test Supply Crate', 'Now contains Test Rune.']])

// A Mage without Alchemy still learns what changed for everybody.
const mage = read(posts)
assert.ok(texts(mage).includes('All stat Elixirs now last 1 hour.'))
assert.ok(texts(mage).includes('Now holds more herbs.'))
assert.ok(texts(mage).some(text => text.includes('less frequent')))
assert.ok(texts(mage).some(text => text.includes('December 14')))
assert.ok(texts(mage).some(text => text.includes('225 reputation')))
assert.ok(texts(mage).some(text => text.startsWith('Diminishing returns')))
assert.ok(texts(mage).some(text => text.startsWith('Arcane fixture')))
assert.ok(!texts(mage).some(text => /warrior/i.test(text)))
assert.equal(mage.changes.find(post => post.url.includes('/9004/')).omitted, 2)
assert.equal(mage.changes.find(post => post.url.includes('/9002/')).omitted, undefined)
// A post about another class alone is a link with its count, never silence.
const druid = parse(9005, 'Balance Druid adjustments', staff(1, list('Starfire fixture fixed.', 'Moonfire fixture fixed.')))
assert.deepEqual(read([...druid, ...letter]).morePosts.map(post => [post.url, post.omitted]), [[druid[0].url, 2]])
assert.equal(read(druid, 'DRUID').morePosts, undefined)

// A small budget drops whole rows, starts with the player's own and counts the rest.
const brief = read(consumables, 'MAGE', {budget: 1200}, {Alchemy: {}})
const [post] = brief.changes
assert.ok(lines(post).length > 1 && lines(post).length < 20)
assert.ok(lines(post).every(text => consumables[0].changes.some(full => full.text === text)))
assert.equal(post.omitted, consumables[0].changes.length - lines(post).length)
assert.deepEqual(post.changes[0].tags, ['alchemy'])
// One word finds every matching change, even where the short list had no room for it.
const flasks = read(posts, 'MAGE', {search: 'Flasks'})
assert.equal(texts(flasks).length, 30)
assert.equal(flasks.morePosts, undefined)
assert.match(flasks.omittedHint, /search/)
// A raid check leaves out other raids, not the news for everyone.
const raids = parse(9006, 'Raid hotfixes', staff(1, '<p>Dungeons and Raids</p>' + list(label('Hyjal Summit', 'Summit fixed.'), label('Barrow Deeps', 'Deeps fixed.')) +
  '<p>Items</p>' + list('Set bonuses fixed.')))
assert.deepEqual(texts(read(raids, 'MAGE', {instance: 'Hyjal Summit'})), ['Summit fixed.', 'Set bonuses fixed.'])

// The largest answer fits the response limit without a second, uncounted cut.
const crowd = Array.from({length: 40}, (_, n) => parse(9100 + n, 'Hotfixes “' + n + '”', staff(1, '<p>Dungeons and Raids</p>' +
  list(label('Hyjal Summit', ...Array.from({length: 80}, (_, i) => `Boss’s “ability” ${i} changed.`))), '2026-12-' + String(1 + n % 19).padStart(2, '0')))).flat()
for (const feed of [crowd, crowd.slice(0, 1)]) {
  const input = {snapshot: {characters: []}, live: player('MAGE'), db: {}, news: {checkedAt: now, posts: feed}}
  const args = {since: '2026-12-01'}
  const out = executeTool('official_news', args, {...input, owner: 'p'}, now / 1000)
  const result = buildToolResult(out, evidenceFor('official_news', out, input, 'p', args, now / 1000))
  assert.ok(new TextEncoder().encode(JSON.stringify(result)).byteLength < 47 * 1024)
  assert.equal(result.structuredContent.page, undefined)
  for (const post of result.structuredContent.changes) assert.equal(lines(post).length + (post.omitted ?? 0), 80)
  const more = result.structuredContent.morePosts ?? []
  assert.equal(result.structuredContent.changes.length + more.length + (result.structuredContent.morePostsCount ?? more.length) - more.length, feed.length + 1)
}

// Posts saved by an older version are read again even though the forum has nothing new, and are marked until then.
const running = topic(2403040, 'WoW: Forever Hotfixes', staff(1, '<p>Items</p>' + list(long)))
const short = {title: running.title, url: base + '/en/wow/t/2403040/1', author_role: 'blue', posted_at: '2026-12-18T20:00:00.000Z', category: 'x',
  changes: [{heading: 'Items', text: long.slice(0, 60) + '…', tags: []}]}
const stale = {posts: [short], market: [], checkedAt: now - 3600_000,
  endpoints: {'/en/wow/t/2403040.json': {attemptedAt: now - 3600_000, etag: '"same"'}}}
assert.match(read([short]).changes[0].excerpt, /link/)
const requests = []
const staffUser = {id: 7, primary_group_name: 'community-manager', admin: true}
const forum = async (url, {headers}) => {
  const {pathname} = new URL(url)
  requests.push(pathname)
  if (pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /en/wow/search\nDisallow: /en/wow/g')
  if (pathname.endsWith('/t/2403040.json')) return headers['If-None-Match'] === '"same"' ? new Response(null, {status: 304})
    : Response.json(running, {headers: {ETag: '"same"'}})
  if (pathname.endsWith('/347.json')) return Response.json({users: [staffUser, {id: 8}], topic_list: {topics: [
    {id: 9201, title: 'Raid leaders keep taking my loot', created_at: '2026-12-19T00:00:00Z', posters: [{user_id: 8}]},
    {id: 9202, title: 'The WoW Forever Podcast: Raiding', created_at: '2026-12-19T00:00:00Z', posters: [{user_id: 7}]},
    {id: 9002, title: 'A letter from the team', created_at: '2026-12-18T00:00:00Z', posters: [{user_id: 7}, {user_id: 8}]},
  ]}})
  if (pathname.endsWith('/t/9002.json')) return Response.json(topic(9002, 'A letter from the team', staff(1, '<p>Large changes will be less frequent from now on.</p>')))
  return new Response(null, {status: 404})
}
const refresh = (state, at = now) => refreshNews({region: 'US', state, now: at, save: () => {}, fetcher: forum})
const fresh = await refresh(stale)
assert.equal(fresh.posts.find(row => row.url === short.url).changes[0].text, long)
assert.equal(read(fresh.posts).changes.find(row => row.url === short.url).excerpt, undefined)
// Staff topics are found by their author, not by words in the title. Player topics cost no request.
assert.ok(fresh.posts.some(row => row.url.endsWith('/t/9002/1')))
assert.ok(!requests.some(path => /\/t\/920[12]\.json/.test(path)))
const count = requests.length
await refresh(fresh, now + 1000)
assert.equal(requests.length, count)
requests.length = 0
await refresh(fresh, now + 3600_000)
assert.ok(requests.filter(path => /\/t\/\d+\.json/.test(path)).length <= 8)
assert.ok(requests.every(path => !path.includes('/search') && !path.includes('/groups')))
// Text comes before the changing request log, so a checkpoint rewrites little storage.
assert.ok(JSON.stringify(fresh).indexOf('"posts"') < JSON.stringify(fresh).indexOf('"endpoints"'))
console.log('Complete, player-wide official changes, counted omissions and cache upgrades passed.')
