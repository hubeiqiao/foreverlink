import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'

const id = 'synthetic-owner'
const now = 1796410000
const sec = (data, t) => ({data, eventTime: t, source: 'general.log'})
const read = (heartbeat, at, tool = 'character', view = 'detail', reconnecting = false) => {
  const live = {currentCharacter: id, updatedAt: at, ...(heartbeat ? {heartbeat} : {}),
    characters: {[id]: {sections: {player: sec({class: 'HUNTER', level: 60}, at)}}}}
  const input = assembleState({characters: [{id, job: 'HUNTER', level: 60}]}, live)
  if (reconnecting) input.live.reconnecting = true
  const result = callTool(resolveTool(tool, {view}), {view}, input, now)
  return {data: result.structuredContent, text: result.content[0].text}
}

test('a read while the helper is silent opens with a saved-data notice', () => {
  const old = now - 9 * 3600
  const {data, text} = read(null, old)
  assert.equal(Object.keys(data)[0], 'notLive')
  assert.equal(data.notLive.status, 'companion_offline')
  assert.equal(data.notLive.lastCaptureAt, new Date(old * 1000).toISOString())
  assert.equal(data.notLive.ageHours, 9)
  assert.match(data.notLive.say, /not live.*helper is not reporting.*Open the answer with this/)
  assert.ok(text.startsWith('{"notLive":{"live":false'))
})

for (const view of ['detail', 'status']) {
  test(`an old game-closed report allows for a delayed login sync in ${view}`, () => {
    const {data, text} = read({at: now - 3600, gameRunning: false}, now - 3600, 'character', view)
    const notice = view === 'detail' ? data.notLive : data.feed
    assert.equal(notice.status, 'game_closed')
    assert.equal(notice.lastCaptureAt ?? notice.uploadedAt, new Date((now - 3600) * 1000).toISOString())
    assert.match(notice.say ?? notice.explain, /game was closed.*last (?:report|session).*if .*in game.*ask again in a minute.*check the ForeverLink helper/i)
    assert.doesNotMatch(text, /helper.*is not running|game is not running/i)
  })
}

test('reconnect notices date saved data and do not override a recent explicit close', () => {
  const old = now - 600
  for (const view of ['detail', 'status']) {
    for (const gameRunning of [false, true]) {
      const {data, text} = read({at: old, gameRunning}, old, 'character', view, true)
      const notice = view === 'detail' ? data.notLive : data.feed
      assert.equal(notice.status, 'reconnecting')
      assert.equal(notice.lastCaptureAt ?? notice.uploadedAt, new Date(old * 1000).toISOString())
      assert.match(notice.say ?? notice.explain, /saved.*connected recently.*reconnect.*again in a few seconds/i)
      assert.doesNotMatch(text, /game (?:is not running|was closed)|start the ForeverLink helper/i)
    }
    const {data} = read({at: now - 30, gameRunning: false}, old, 'character', view, true)
    assert.equal((data.notLive ?? data.feed).status, 'game_closed')
  }
})

test('a closed game with a running helper does not blame the helper', () => {
  const {data} = read({at: now - 30, gameRunning: false}, now - 2 * 3600)
  assert.equal(data.notLive.status, 'game_closed')
  assert.match(data.notLive.say, /game is not running/)
  assert.doesNotMatch(data.notLive.say, /not running on that computer|helper on that computer is not running/)
})

test('live reads and diagnostic views carry no notice', () => {
  assert.equal(read({at: now - 5, gameRunning: true}, now - 5).data.notLive, undefined)
  assert.equal(read(null, now - 9 * 3600, 'character', 'status').data.notLive, undefined)
  assert.equal(read(null, now - 9 * 3600, 'economy', 'history').data.notLive, undefined)
})
