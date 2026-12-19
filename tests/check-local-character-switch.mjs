import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtemp, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {expandResult} from './provenance.mjs'

const stateDir = await mkdtemp(join(tmpdir(), 'foreverlink-switch-'))
const client = new Client({name: 'Local character switch test', version: '1.0.0'})
const server = fileURLToPath(new URL('../server/local-mcp.mjs', import.meta.url))
const druid = '00112233-00000001'
const warlock = '00112233-00000002'
const now = Date.now() / 1000
const write = (file, value) => writeFile(join(stateDir, file), JSON.stringify(value))
const health = () => spawnSync(process.execPath, [server, '--state-dir', stateDir, '--health'], {encoding: 'utf8'})
const capture = (id, job, level, money) => ({
  currentCharacter: id,
  heartbeat: {at: now, gameRunning: true},
  characters: {[id]: {sections: {
    player: {data: {class: job, level, money}, source: 'general.log', eventTime: now},
    bags: {data: {items: [[money, 1]]}, source: 'general.log', eventTime: now},
  }}},
})

try {
  await write('latest.json', {characters: [{id: druid, job: 'DRUID', level: 38, copper: 111}],
    savedUTC: {}, markets: {}})
  await write('live-state.json', capture(druid, 'DRUID', 38, 111))
  const clock = join(stateDir, 'clock.mjs')
  await write('offset', 0)
  await writeFile(clock, `import {readFileSync} from 'node:fs'
    const wall = Date.now
    Date.now = () => wall() + Number(readFileSync(new URL('./offset',import.meta.url))) * 1000`)
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ['--import', clock, server, '--state-dir', stateDir],
    stderr: 'inherit',
  }))
  const ask = async args => (await client.callTool({name: 'character', arguments: args})).structuredContent
  assert.equal((await ask({view: 'sources'})).character.id, druid)

  const timers = async () => (await client.callTool({name:'professions',arguments:{view:'recipes'}})).structuredContent.cooldowns
  const capturedAt = Math.floor(now) - 100
  for (const [offset, complete] of [[0,true], [10,false], [-10,true], [null,null], [20,true]]) {
    if (offset === null) {
      await rm(join(stateDir, 'live-state.json'))
      assert.deepEqual((await timers()).map(r => r.recipeId), [17187])
    }
    const doc = capture(druid, 'DRUID', 38, 111)
    if (offset !== null) doc.characters[druid].sections.craftCooldowns = {
      source:'general.log', eventTime:capturedAt+offset, data:{sequence:100+offset, complete,
        rows:offset === 0 ? [{spell:17187,profession:'Alchemy',remainingSeconds:169200}] : []}}
    await write('live-state.json', doc)
    assert.deepEqual((await timers()).map(r => r.recipeId), offset === 20 ? [] : [17187])
  }

  // Restart the stdio server between receipts. A fast zero must not replace a later cast.
  for (const [sequence,seconds,skew,expected] of [[121,0,12,0],[122,169200,16,169200],[121,0,12,169200]]) {
    const doc = capture(druid,'DRUID',38,111)
    doc.characters[druid].sections.craftCooldowns = {source:'general.log',eventTime:Math.floor(now)+skew,
      data:{complete:true,sequence,rows:[{spell:17187,profession:'Alchemy',remainingSeconds:seconds}]}}
    await write('live-state.json',doc)
    const cold = new Client({name:'Cold timer read',version:'1.0.0'})
    await cold.connect(new StdioClientTransport({command:process.execPath,args:[server,'--state-dir',stateDir]}))
    try {
      const view = (await cold.callTool({name:'professions',arguments:{view:'recipes'}})).structuredContent
      assert.equal(view.cooldowns[0].lastSeen.remainingSeconds,expected)
      if (expected !== seconds) {
        assert.equal(view.cooldowns[0].status,'unknown')
        assert.equal(view.cooldowns[0].remainingSecondsNow,null)
      }
    } finally { await cold.close() }
  }

  // Jump the host clock in one running process, then accept a new reading after rollback.
  const sample = capture(druid,'DRUID',38,111)
  const section = sample.characters[druid].sections
  section.bags.data.items = [[15846,1]]
  section.craftCooldowns = {source:'general.log',eventTime:now,data:{complete:true,sequence:123,
    coverage:{Alchemy:[123,171],'@tools':[123]},rows:[{spell:17187,profession:'Alchemy',remainingSeconds:120},{item:15846,remainingSeconds:240}]}}
  await write('live-state.json',sample)
  const first = await timers()
  await write('offset',301)
  const jumped = await timers()
  assert.deepEqual(jumped.map(t=>t.status),['cooling','cooling'])
  assert.deepEqual(jumped.map(t=>t.lastSeen),first.map(t=>t.lastSeen))
  assert.ok(jumped.every(t=>t.remainingSecondsNow >= t.lastSeen.remainingSeconds-2))
  await write('offset',-301)
  const data = section.craftCooldowns.data
  data.sequence = data.coverage.Alchemy[0] = 124
  data.rows[0].remainingSeconds = 600
  await write('live-state.json',sample)
  assert.equal((await timers()).find(t=>t.recipeId===17187).lastSeen.remainingSeconds,600)
  await write('offset',0)
  assert.ok((await timers()).find(t=>t.recipeId===17187).remainingSecondsNow >= 598)
  for (const [pc,n,seconds,expected] of [['a',42,0,0],['b',1,169200,169200],['a',42,0,169200],['b',2,169190,169190]]) {
    data.installationId = pc.repeat(24)
    data.sequence = data.coverage.Alchemy[0] = data.coverage['@tools'][0] = n
    data.rows[0].remainingSeconds = seconds
    await write('live-state.json',sample)
    assert.equal((await timers()).find(t=>t.recipeId===17187).lastSeen.remainingSeconds,expected)
  }

  // Only an unseen pre-reload profession sequence invalidates the archived estimate.
  data.rows = []
  for (const [seq,lastPublished,expected] of [[3,2,169190],[5,4,undefined]]) {
    data.sequence = seq
    data.coverage = {Alchemy:[lastPublished,171,'unknown']}
    await write('live-state.json',sample)
    assert.equal((await timers()).find(t=>t.recipeId===17187)?.lastSeen.remainingSeconds,expected)
  }

  // After confirmed removal, neither loss of live-state nor a replay can restore stale ownership.
  const original = capture(druid,'DRUID',38,111)
  const sectionsBefore = original.characters[druid].sections
  sectionsBefore.player.data.name = 'Deadbeef'
  sectionsBefore.bags.data.items = [[15846,1]]
  const seen = capturedAt+30
  sectionsBefore.craftCooldowns = {source:'general.log',eventTime:seen,data:{sequence:130,complete:true,
    rows:[{spell:17187,profession:'Alchemy',remainingSeconds:0},{item:15846,remainingSeconds:0}]}}
  await write('live-state.json',original)
  assert.equal((await timers()).length,2)
  await assert.rejects(client.callTool({name:'professions',arguments:{view:'recipes',id:'deadbeef-12345678'}}),
    /Unknown character id/)
  const removed = capture(druid,'DRUID',38,111)
  removed.characters[druid].sections.skills = {eventTime:now,source:'general.log',data:{skills:[{kind:'profession',name:'Tailoring',rank:1}]}}
  await write('live-state.json',removed)
  assert.deepEqual(await timers(),[])
  await rm(join(stateDir,'live-state.json'))
  assert.deepEqual(await timers(),[])
  await write('live-state.json',original)
  assert.deepEqual(await timers(),[])
  await write('live-state.json',capture(druid,'DRUID',38,111))
  assert.deepEqual(await timers(),[])

  // An unseen intermediate capture is newer than the old timers but predates their removal.
  const intermediate = structuredClone(original)
  const timer = intermediate.characters[druid].sections.craftCooldowns
  timer.eventTime++
  timer.data.sequence++
  delete intermediate.characters[druid].sections.bags
  await write('live-state.json',intermediate)
  assert.deepEqual(await timers(),[])
  await write('live-state.json',capture(druid,'DRUID',38,111))
  assert.deepEqual(await timers(),[])

  // The id must survive a local server restart between the two logins.
  const restarted = new Client({name: 'Restarted client', version: '1.0.0'})
  await restarted.connect(new StdioClientTransport({command: process.execPath, args: [server, '--state-dir', stateDir]}))

  // The companion follows the switch before WoW writes the new character's SavedVariables.
  await write('live-state.json', capture(warlock, 'WARLOCK', 32, 222))
  try {
    const status = (await restarted.callTool({name: 'character', arguments: {view: 'status'}})).structuredContent
    assert.deepEqual(status.knownCharacters.map(row => row.id), [warlock, druid])
  } finally { await restarted.close() }
  const active = await ask({view: 'sources'})
  assert.equal(active.character.id, warlock)
  assert.equal(active.character.class, 'WARLOCK')
  assert.equal(active.character.copper, 222)
  assert.doesNotMatch(JSON.stringify(active), /DRUID|00112233-00000001/)
  const detail = await ask({view: 'detail', section: 'bags', id: warlock})
  assert.equal(detail.bags.items[0].id, 222)
  const liveHealth = health()
  assert.equal(liveHealth.status, 0)
  const status = JSON.parse(liveHealth.stdout)
  assert.equal(status.character, 'resolved')
  assert.equal(status.snapshot, false)
  const overview = await ask({view: 'overview'})
  assert.deepEqual(overview.characters.map(({id, job}) => ({id, job})), [{id: warlock, job: 'WARLOCK'}])

  assert.deepEqual(overview.knownCharacters.map(row => row.id), [warlock, druid])
  const alt = await ask({view: 'detail', section: 'bags', id: druid})
  assert.equal(alt.bags.items[0].id, 111)
  assert.equal(alt.characterObservation.current, false)
  assert.equal((await ask({view: 'sources'})).character.id, warlock)

  // An unchanged profile can be older than a recent live heartbeat from its owner.
  const quiet = capture(warlock, 'WARLOCK', 32, 222)
  const sections = quiet.characters[warlock].sections
  sections.player.eventTime = now - 3600
  sections.beat = {data: {t: now}, source: 'general.log', eventTime: now}
  await write('live-state.json', quiet)
  const quietHealth = health()
  assert.equal(quietHealth.status, 0)
  assert.equal(JSON.parse(quietHealth.stdout).capture, 'stale')

  // A heartbeat from another character cannot confirm the selected owner.
  quiet.characters[druid] = capture(druid, 'DRUID', 38, 111).characters[druid]
  quiet.characters[druid].sections.beat = sections.beat
  delete sections.beat
  await write('live-state.json', quiet)
  assert.equal(health().status, 1)

  await write('latest.json', {characters: [{id: warlock, job: 'WARLOCK', level: 32, copper: 222}],
    savedUTC: {}, markets: {}})
  await write('live-state.json', capture(druid, 'DRUID', 38, 111))
  assert.equal((await ask({view: 'sources'})).character.id, druid)

  // The helper's handoff capture drops currentCharacter while it still holds only the druid's record.
  await write('latest.json', {characters: [{id: druid, job: 'DRUID', level: 38, copper: 111}], savedUTC: {}, markets: {}})
  const banked = capture(druid, 'DRUID', 38, 111)
  banked.characters[druid].sections.bank = {data: {items: [[333, 1]]}, source: 'general.log', eventTime: now}
  await write('live-state.json', banked)
  assert.equal((await ask({view: 'detail', section: 'bank'})).bank.items[0].id, 333)
  await write('live-state.json', {heartbeat: {at: now, gameRunning: false}, updatedAt: now, characters: {}})
  const stopped = await ask({view: 'detail', section: 'bank'})
  assert.deepEqual([stopped.bank.items[0]?.id, stopped.notLive.status], [333, 'game_closed'])
  const unread = structuredClone(banked)
  unread.characters[druid].sections.mail = {data: {mails: []}, source: 'general.log', eventTime: now}
  for (const bank of [
    {data: {items: []}, source: 'savedvariables', eventTime: now + 1},
    {data: {items: [[444, 2]]}, source: 'general.log', eventTime: now - 10},
  ]) {
    unread.characters[druid].sections.bank = bank
    await write('live-state.json', unread)
    const kept = expandResult({structuredContent: await ask({view: 'detail', section: 'bank'})}).structuredContent
    assert.deepEqual([kept.bank.items[0]?.id, kept.bank.as_of], [333, new Date(now * 1000).toISOString()])
  }
  delete banked.currentCharacter
  await write('live-state.json', banked)
  const handoff = await ask({view: 'detail', section: 'bank'})
  assert.deepEqual([handoff.id, handoff.bank.items[0]?.id], [druid, 333])
  await write('live-state.json', capture(warlock, 'WARLOCK', 32, 222))
  assert.equal((await ask({view: 'sources'})).character.id, warlock)
  assert.equal((await ask({view: 'detail', section: 'bank', id: druid})).bank.items[0]?.id, 333)
  // Back on the druid, the restarted helper no longer holds its bank read.
  await write('live-state.json', capture(druid, 'DRUID', 38, 111))
  const returned = await ask({view: 'detail', section: 'bank'})
  assert.deepEqual([returned.id, returned.bank.items[0]?.id], [druid, 333])
  assert.equal((await ask({view: 'detail', section: 'bank', id: warlock})).bank.status, 'unknown')

  await write('latest.json', {characters: [{id: warlock, job: 'WARLOCK', level: 32, copper: 222}], savedUTC: {}, markets: {}})

  // Installations without a live owner can still read their saved snapshot.
  await rm(join(stateDir, 'live-state.json'))
  assert.equal((await ask({view: 'sources'})).character.id, warlock)
  const stock = async () => (await client.callTool({name: 'economy',
    arguments: {view: 'inventory', item: '333'}})).structuredContent.bank
  const savedAt = new Date((now - 120) * 1000).toISOString()
  await write('latest.json', {characters: [{id: warlock, bank: {6: [{slot: 1, id: 333, count: 7}]}}],
    savedUTC: {'00112233-BagBrother': savedAt}, markets: {}})
  assert.equal((await stock()).count, 7)
  // The helper may switch the live character before latest.json catches up.
  await write('live-state.json', capture(warlock, 'WARLOCK', 32, 222))
  await write('latest.json', {characters: [{id: druid}], savedUTC: {}, markets: {}})
  assert.equal((await stock()).count, 7)
  await write('latest.json', {characters: [{id: warlock, bank: {6: []}}],
    savedUTC: {'00112233-BagBrother': new Date(now * 1000).toISOString()}, markets: {}})
  const retained = await stock()
  assert.deepEqual([retained.count, retained.as_of], [7, savedAt])
  console.log('Local MCP follows the active character on the same connection while the snapshot is still stale')
} finally {
  await client.close()
  await rm(stateDir, {recursive: true, force: true})
}
