// When an open home page reads again. The rule is taken from the page itself.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'

const rule = readFileSync('companion/home_page.py', 'utf8').match(/const opened = Date\.now\(\)[\s\S]*?\n}\n/)[0]
function reads(age, {waiting = false, hidden = false, scrolled = 0, dialog = null, seen = 'same', after} = {}) {
  let now = 0, count = 0
  const look = new Function('Date', 'document', 'scrollY', 'waiting', 'seen', 'moment', 'end', 'location', rule + 'return look')(
    {now: () => now}, {hidden, querySelectorAll: () => [], querySelector: () => dialog}, scrolled, waiting, seen, 'same', Infinity,
    {replace() { count++ }})
  now = age
  look(after)
  return count
}
test('a page in view reads again every five minutes, or every minute while it waits', () => {
  assert.equal(reads(240_000), 0)
  assert.equal(reads(301_000), 1)
  assert.equal(reads(59_000, {waiting: true}), 0)
  assert.equal(reads(61_000, {waiting: true}), 1)
})
test('a hidden page, a page being read and an open dialog are left alone', () => {
  for (const state of [{hidden: true}, {hidden: true, waiting: true}, {scrolled: 300}, {dialog: {}}]) assert.equal(reads(3_600_000, state), 0)
})
test('the game and a return to the page count at any time', () => {
  assert.equal(reads(1000, {seen: 'changed', hidden: true}), 1)
  assert.equal(reads(21_000, {after: 20_000}), 1)
  assert.equal(reads(5000, {after: 20_000}), 0)
})
