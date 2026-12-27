import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'

const id = 'synthetic-owner'
const now = 1796410000
const sec = (data, t) => ({data, eventTime: t, source: 'general.log'})
const read = (heartbeat, at, tool = 'character', view = 'detail', reconnecting = false, unanswered = false) => {
  const live = {currentCharacter: id, updatedAt: at, ...(heartbeat ? {heartbeat} : {}),
    characters: {[id]: {sections: {player: sec({class: 'HUNTER', level: 60}, at)}}}}
  const input = assembleState({characters: [{id, job: 'HUNTER', level: 60}]}, live)
  if (reconnecting) input.live.reconnecting = true
  if (unanswered) input.live.unanswered = true
  const result = callTool(resolveTool(tool, {view}), {view}, input, now)
  return {data: result.structuredContent, text: result.content[0].text}
}

test('stale and missing heartbeats explain how to restart the hidden helper from either diagnostic view', () => {
  const old = now - 20 * 3600
  for (const view of ['status', 'sources']) {
    const args = {view}
    const first = callTool(resolveTool('character', args), args, assembleState({characters: [{id}]}, null), now)
    for (const feed of [first.structuredContent.feed, read(null, old, 'character', view).data.feed,
      read({at: old, gameRunning: true, companionVersion: '0.4.2'}, old, 'character', view).data.feed,
      read({at: old, gameRunning: false}, old, 'character', view).data.feed]) {
      const {explain} = feed
      assert.match(explain, /Windows.*no window or tray icon/i)
      assert.match(explain, /pairing page is not the helper/i)
      assert.match(explain, /restart the computer where you play, or sign out and back in/i)
      assert.match(explain, /\/reload or \/flk sync.*recheck.*heartbeat.*(?:capture|record)/i)
      if (['companion_offline', 'capture_stale'].includes(feed.status)) assert.match(feed.how, /already restarted.*Protection history/i)
      assert.doesNotMatch(explain, /download|upgrade.*helper/i)
      // Only a player who never connected needs the installer link.
      if (feed.status === 'no_live_data') assert.match(explain, /never installed.*wowforeverlink\.com/i)
      // A connected player is never sent to an installer, a log file or a system tool.
      else assert.doesNotMatch(explain, /wowforeverlink\.com|ForeverLinkSetup|installer|Task Scheduler|companion\.log|LOCALAPPDATA/i)
      if (feed.status === 'capture_stale') {
        assert.equal(feed.companionHeartbeatAgeSeconds, 72000)
        assert.match(explain, /on demand.*if /i)
        assert.doesNotMatch(explain, /disconnected|offline|reconnect/i)
      }
    }
  }
})

test('a helper that stays offline comes with the restart and the step after it', () => {
  const old = now - 20 * 3600
  const ids = data => (data.playerSteps?.procedures ?? []).map(row => row.id).filter(id => id.startsWith('helper'))
  // "Heartbeat and capture stay stale" after a full restart was the player's report.
  assert.deepEqual(ids(read({at: old, gameRunning: true, companionVersion: '0.4.78'}, old, 'character', 'status').data), ['helper_restart', 'helper_reinstall'])
  assert.deepEqual(ids(read(null, old, 'character', 'sources').data), ['helper_restart', 'helper_reinstall'])
  // An answer with data stays short and points to the question that has the next step.
  const data = read(null, old).data
  assert.deepEqual(ids(data), ['helper_restart'])
  assert.match(data.playerSteps.procedures[0].worked, /Is ForeverLink connected\?/)
  assert.deepEqual(ids(read({at: now - 200, gameRunning: true}, now - 5, 'character', 'status').data), [])
  assert.deepEqual(ids(read({at: old, gameRunning: false}, old, 'character', 'status').data), [])
})

test('fresh reports, a recent capture and a reconnect do not prompt a helper restart', () => {
  for (const [age, captureAge, reconnecting] of [[5, 5], [151, 5], [600, 600, true]]) {
    const {data} = read({at: now - age, gameRunning: true}, now - captureAge, 'character', 'status', reconnecting)
    assert.doesNotMatch(data.feed.explain, /ForeverLinkSetup|Task Scheduler|kickstart/)
  }
})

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

test('an unanswered refresh opens with the age of the saved capture', () => {
  for (const [seconds, ago] of [[1, '1 second ago'], [100, '100 seconds ago'], [600, '10 minutes ago'], [9 * 3600, '9 hours ago'], [72 * 3600, '3 days ago']]) {
    const at = now - seconds
    for (const [tool, view] of [['character', 'detail'], ['economy', 'craft'], ['combat', 'encounters']]) {
      const {data} = read({at, gameRunning: true}, at, tool, view, false, true)
      assert.equal(Object.keys(data)[0], 'notLive')
      assert.equal(data.notLive.status, 'refresh_unanswered')
      assert.equal(data.notLive.lastCaptureAt, new Date(at * 1000).toISOString())
      assert.equal(data.notLive.ageSeconds, seconds)
      assert.ok(data.notLive.say.includes(`(${ago})`), data.notLive.say)
      assert.match(data.notLive.say, /not live.*did not answer in time.*Open the answer with this/)
      assert.doesNotMatch(data.notLive.say, /download|install|restart|terminal/i)
    }
  }
  // Clearer states keep their own notice, and diagnostic views keep their feed.
  assert.equal(read({at: now - 600, gameRunning: true}, now - 600, 'character', 'detail', true, true).data.notLive.status, 'reconnecting')
  assert.equal(read({at: now - 600, gameRunning: false}, now - 600, 'character', 'detail', false, true).data.notLive.status, 'game_closed')
  assert.equal(read({at: now - 600, gameRunning: true}, now - 600, 'character', 'status', false, true).data.notLive, undefined)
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
