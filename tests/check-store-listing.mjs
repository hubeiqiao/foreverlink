// The Microsoft Store drafts in docs/store: length limits of Partner Center, policy 10.1.3 and our own wording rules.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = name => readFileSync(new URL(`../docs/store/${name}`, import.meta.url), 'utf8')
const sections = text => Object.fromEntries(text.split(/^## /m).slice(1).map(part => [part.slice(0, part.indexOf('\n')), part.slice(part.indexOf('\n')).trim()]))
const items = text => text.split('\n').filter(line => line.startsWith('- ')).map(line => line.slice(2))
const claims = /\bapproved\b|\bsafe\b|\bcompliant\b|false positive|achievement|官方认可|合规|误报|成就|安全/i
const private_ = /\b[23456789A-HJKMNP-Z]{8}\b|@(?!wowforeverlink\.com)[\w-]+\.\w+/

const count = {}
for (const [name, game, independent] of [['listing-en.md', 'World of Warcraft: Forever', 'not affiliated with Blizzard'],
  ['listing-zh-CN.md', '《魔兽世界：无限》', '与暴雪娱乐没有关联']]) {
  const text = read(name), part = sections(text)
  const description = part.Description, features = items(part.Features), terms = items(part['Search terms']), captions = items(part['Screenshot captions'])
  assert.ok(part['Short description'].length <= 270, name)
  assert.ok(description.length <= 10000 && description.split('\n')[0].includes(game), name + ' names the game first')
  assert.ok(description.includes(independent) && description.includes('support@wowforeverlink.com'), name)
  assert.ok(description.indexOf('ChatGPT') < description.indexOf('Claude'), name)
  assert.doesNotMatch(description, /https?:|<\w/, name + ' has no link or markup')
  assert.ok(features.length <= 20 && features.every(line => line.length <= 200), name)
  assert.ok(terms.length <= 7 && terms.every(term => term.length <= 30 && !/gpt|claude|warcraft|wow|魔兽|blizzard|free|免费/i.test(term)), name + ' search terms')
  assert.ok(captions.every(line => line.split(': ').slice(1).join(': ').length <= 200), name)
  assert.doesNotMatch(text, claims, name)
  const lines = [...description.split('\n'), ...features].filter(line => line.length > 12)
  assert.equal(new Set(lines).size, lines.length, name + ' repeats a line')
  count[name] = [description.split('\n').length, features.length, terms.length, captions.map(line => line.split(':')[0]).join()].join('|')
}
assert.equal(count['listing-en.md'], count['listing-zh-CN.md'], 'both languages say the same')
for (const name of ['README.md', 'certification.md', 'privacy-and-age.md', 'listing-en.md', 'listing-zh-CN.md']) assert.doesNotMatch(read(name), private_, name)
console.log('store listing OK')
