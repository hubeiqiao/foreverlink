import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import registry from '../data/forever_content.json' with {type: 'json'}
import {instanceInfo} from '../server/forever-content.mjs'

const inputs = process.argv.slice(2)
if (!inputs.length) {
  for (const region of ['US', 'EU']) inputs.push(fileURLToPath(new URL(`../.forever-state/forever-news-${region}.json`, import.meta.url)))
}
const instances = Object.entries(registry).flatMap(([bucket, rows]) => rows.map((row, index) => ({bucket, index, row})))
const known = new Map(instances.map(entry => [entry.row.name, entry]))
const changes = new Map()
const unclassified = new Map()
for (const path of inputs) {
  let cache
  try {
    cache = JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') continue
    throw error
  }
  for (const post of cache.posts ?? []) {
    if (post.author_role !== 'blue' || !/^https:\/\/(us|eu)\.forums\.blizzard\.com\/en\/wow\/t\//.test(post.url)) continue
    const excerpts = (post.changes || []).map(c => [c.heading, c.text, ...(c.tags ?? [])].join(' ')).join(' ')
    const text = [post.title, excerpts].join(' ')
    if (!/\b(?:raids?|dungeons?|attunements?|attun(?:e|ed)|lockouts?)\b/i.test(text)) continue
    const topics = new Set((post.changes ?? []).flatMap(change => change.tags ?? [])
      .map(tag => instanceInfo(tag)?.name).filter(Boolean))
    for (const {row} of instances) {
      if (text.toLowerCase().includes(row.name.toLowerCase())) topics.add(row.name)
    }
    if (!topics.size) unclassified.set(post.url, {title: post.title, source: post.url})
    for (const topic of topics) {
      const {bucket, index, row} = known.get(topic)
      if (row.source.includes(post.url)) continue
      const evidence = (post.changes ?? []).filter(change => [change.heading, ...change.tags]
        .some(tag => instanceInfo(tag)?.name === topic) || change.text.toLowerCase().includes(topic.toLowerCase()))
        .map(change => change.text).slice(0, 3)
      changes.set(topic + '\0' + post.url, {op: 'add', path: `/${bucket}/${index}/source/-`, value: post.url,
        instance: topic, current_status: row.status, evidence,
        review: 'Check the linked post and update status, requirements and verified_at only if supported.'})
    }
  }
}
console.log(JSON.stringify({
  proposed_source_diffs: [...changes.values()],
  unclassified_posts_for_review: [...unclassified.values()],
}, null, 2))
