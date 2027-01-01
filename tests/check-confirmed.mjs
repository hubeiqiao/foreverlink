// "current" is a claim about the game. It may reach only as far as the addon has proved it, never to the upload.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {projectLive} from '../server/live-schema.mjs'
import {feedStatus, liveQuery, sectionFreshness} from '../server/live-tools.mjs'

const now = 1796900000, id = 'fixture'
const iso = t => new Date(t * 1000).toISOString()
const row = (at, data) => ({eventTime: at, lineTime: at, observedAt: at, source: 'general.log', data})
const carrier = (kind, at, data) => {
  const key = ('!FLK2:' + kind).padEnd(121, '_')
  return {[key]: row(at, {profession: key, count: 1, recipes: [{name: JSON.stringify(data)}]})}
}
const all = ['player', 'equip', 'bags', 'quests', 'skills', 'rep', 'talents', 'stats', 'auras']
// Everything was read an hour ago. The game was last heard 90 seconds before this upload.
const heard = now - 90, old = now - 3600
function capture({checked, checkedAt = heard, errors, login = old - 5} = {}) {
  const live = projectLive({version: 1, generation: 1, currentCharacter: id, updatedAt: now, heartbeat: {at: now, gameRunning: true, companionVersion: '0.4.79'},
    characters: {[id]: {client: row(login, {version: '0.4.86'}), ...(errors ? {errors} : {}),
      sections: {player: row(old, {name: 'Oak', level: 30, xp: 5, xpMax: 10}), bags: row(old, {money: 5, items: [[2589, 3]]}),
        skills: row(old, {skills: [{name: 'Alchemy', rank: 100, max: 150, skillLine: 171, kind: 'profession'}]}), beat: row(heard, {t: heard})},
      recipes: checked ? carrier('checked', checkedAt, checked) : {}}}})
  const c = live.characters[id], feed = feedStatus(live, c, now)
  return {live, c, feed, of: kind => sectionFreshness(c, kind, feed.confirmedAt)}
}

test('an upload proves nothing about the game: the newest word from the addon is the limit', () => {
  const {feed, of} = capture()
  assert.equal(feed.status, 'live')
  assert.equal(feed.confirmedAt, iso(heard))
  assert.deepEqual([of('player').state, of('player').confirmedAt], ['current', iso(heard)])
})

test('an older addon keeps its records current and names the doubt once, so nobody is sent to /reload for nothing', () => {
  const {feed, of} = capture()
  for (const kind of ['bags', 'skills']) {
    assert.deepEqual([of(kind).state, of(kind).lastChangedAt, of(kind).confirmedAt], ['current', iso(old), iso(heard)], kind)
    assert.match(of(kind).explain, /confirmed current at .*If something the player just changed is missing, \/reload/)
  }
  assert.doesNotMatch(of('player').explain, /reload/)
  assert.equal(feed.explain.split('/reload').length, 2)
  assert.doesNotMatch(feed.explain, /Not confirmed/)
})

test('a kind that the addon compared with the game is current until that moment', () => {
  const {feed, of} = capture({checked: {readAt: heard, kinds: all}})
  for (const kind of ['player', 'bags', 'skills']) {
    assert.deepEqual([of(kind).state, of(kind).lastChangedAt, of(kind).confirmedAt], ['current', iso(old), iso(heard)], kind)
  }
  assert.doesNotMatch(feed.explain, /Not confirmed/)
})

test('a read that failed, and a comparison that is too old, confirm nothing', () => {
  const failed = capture({checked: {readAt: heard, kinds: ['player'], failed: ['bags', 'pet']}})
  assert.deepEqual([failed.of('player').state, failed.of('bags').state, failed.of('skills').state], ['current', 'as_of', 'as_of'])
  assert.match(failed.of('bags').explain, /could not read it again/)
  assert.doesNotMatch(failed.of('skills').explain, /could not read/)
  assert.deepEqual(liveQuery(null, failed.live, 'live_status', {lang: 'en'}, now).failedReads, {kinds: ['bags', 'pet'], at: iso(heard)})
  const fight = capture({checked: {readAt: now - 900, kinds: all}, checkedAt: now - 900})
  assert.deepEqual([fight.of('bags').state, fight.of('bags').lastReadAt], ['as_of', iso(now - 900)])
  assert.match(fight.of('bags').explain, /by itself after the fight/)
})

test('a comparison of an earlier login says nothing about this one', () => {
  const {of} = capture({checked: {readAt: old - 60, kinds: all}, checkedAt: old - 60})
  assert.match(of('bags').explain, /just changed is missing/)
})

test('a failed read of an older addon names the doubt and nothing more', () => {
  const {of} = capture({errors: [{...row(now - 200), data: {err: 'collector_failed'}}]})
  assert.equal(of('player').state, 'current')
  assert.match(of('player').explain, /just changed is missing/)
  assert.doesNotMatch(capture({errors: [{...row(old - 1), data: {err: 'collector_failed'}}]}).of('player').explain, /reload/)
})

test('the comparison carries kinds and a time only', () => {
  const stored = data => capture({checked: data}).c.sections.checked?.data
  assert.deepEqual(stored({readAt: heard, kinds: ['bags'], failed: ['pet', 'Private Player', 5], name: 'PrivatePlayer'}), {readAt: heard, kinds: ['bags'], failed: ['pet']})
  for (const bad of [{readAt: 'x', kinds: []}, {readAt: heard, kinds: ['PrivatePlayer']}, {kinds: all}]) assert.equal(stored(bad), undefined)
})
