import assert from 'node:assert/strict'
import {readdirSync, readFileSync} from 'node:fs'
import {test} from 'node:test'
import {projectLive} from '../server/live-schema.mjs'
import {assembleState, callTool, mergeMarket} from '../server/mcp-core.mjs'
import {plain, procedure, procedureIds, steps, withPlayerSteps} from '../server/player-steps.mjs'
import {executeTool, resolveTool, tools} from '../server/tool-query.mjs'
import {fixture} from './eval/fixture.mjs'

// Players are beginners. Whatever an answer says is missing must come with the exact steps, and nobody should have
// to ask for them. Every view runs here with its data taken away, one piece at a time.
const now = 1796900000, DAY = 86400
const AUCTIONATOR = 'Auctionator.API.v1.GetAuctionPriceByItemID'
const saved = 'f00dcafe-'
const at = new Date(now * 1000).toISOString()
const sec = data => ({eventTime: now - 60, observedAt: now - 60, source: 'general.log', data})

function base() {
  const f = fixture(now, false, {compact: true}), live = mergeMarket(f.live, f.market), c = live.characters[f.id]
  Object.assign(c.sections, {
    skills: sec({skills: [['Alchemy', 171], ['Mining', 186], ['Cooking', 185]].map(([name, skillLine]) => ({name, rank: 100, max: 150, kind: 'profession', skillLine}))}),
    meta: sec({currencies: [{id: 1792, name: 'Honor', quantity: 50}], bindLocation: 'Fixture Inn', ridingRank: 75}),
  })
  c.client = sec({version: '0.4.72', caps: {[AUCTIONATOR]: true}})
  return {...f, live, c, char: f.snapshot.characters[0]}
}

const states = {full: () => {}}
for (const kind of Object.keys(base().c.sections)) {
  states['no ' + kind] = s => { delete s.c.sections[kind] }
  states['old ' + kind] = s => {
    const row = s.c.sections[kind]
    row.eventTime = row.observedAt = now - 60 * DAY
    if (row.data?.at) row.data.at = now - 60 * DAY
  }
  states['unavailable ' + kind] = s => {
    s.c.unavailable[kind] = {...sec(), reason: 'fixture'}
    delete s.c.sections[kind]
  }
}
for (const version of ['0.4.30', '0.4.47', '0.4.50', '0.4.65', '0.4.67', '0.4.70', '0.4.71', undefined]) states['addon ' + version] = s => {
  s.c.client.data.version = version
  const {player, bags, equip, skills} = s.c.sections
  s.c.sections = {player, bags, equip, skills}
}
const noAddons = s => {
  delete s.c.sections.ahScan
  s.c.client.data.caps[AUCTIONATOR] = false
  Object.assign(s.snapshot, {markets: {}, knowledge: {}, savedUTC: {[saved + 'ForeverLink']: at}})
  s.snapshot.auctionItems.vendor = {}
  Object.assign(s.char, {market: null, questieCompleted: null, context: {saved_at: {}}, equipment: [], bags: {}})
  delete s.db.gear
  s.db.quests = {}
}
Object.assign(states, {
  'no recipes': s => { s.c.recipes = {}; delete s.char.savedRecipes },
  'no scan': s => { delete s.c.sections.ahScan; s.snapshot.markets = {} },
  'quick scan': s => { s.c.sections.ahScan.data.items = s.c.sections.ahScan.data.items.map(row => [row[0], row[1], 0, row[3], row[4], []]) },
  'no other addon': noAddons,
  'other addons empty': s => {
    noAddons(s)
    s.c.client.data.caps[AUCTIONATOR] = true
    for (const addon of ['Auctionator', 'Questie', 'QuestieDB', 'Syndicator', 'Journalator', 'NovaInstanceTracker', 'Attune', 'Tamed', 'DungeonsForeverProf',
      'DungeonsForeverGear', 'DungeonsForeverQuest', 'DungeonsForeverFaction', 'DungeonsForeverClass', 'DungeonsForeverSpell', 'DungeonsForeverPvP']) s.snapshot.savedUTC[saved + addon] = at
  },
  'no snapshot': s => { s.snapshot = null },
  'no live': s => { s.live = null },
  'no sections': s => { s.c.sections = {player: s.c.sections.player}; s.c.recipes = {} },
  'nothing at all': s => { s.live = s.snapshot = null },
  'armory only': s => {
    s.live = s.snapshot = s.db = null
    s.more = {armoryOnly: true, armory: {status: 'known', as_of: at, url: 'https://example.test/forever/us/armory/sample-fixture',
      data: {level: 60, class: 'Hunter', race: 'Night Elf', faction: 'Alliance', guild: null, gear: [{slot: 'head', id: 100, name: 'Hood'}],
        stats: [], hitFromGear: null, talents: [], professions: []}}}
  },
  'helper gone': s => { s.live.heartbeat = {at: now - 9000, gameRunning: true}; s.live.updatedAt = now - 9000; s.gone = true },
  'no login record': s => { delete s.c.client },
  'no heartbeat': s => { delete s.live.heartbeat; s.live.updatedAt = now - 9000 },
  'addon silent': s => { for (const row of [...Object.values(s.c.sections), ...Object.values(s.c.recipes), s.c.client]) row.eventTime = row.observedAt = now - 4000 },
  collapsed: s => {
    s.c.sections.rep.data.collapsed = ['Fixture']
    Object.assign(s.c.sections.meta.data, {currencyDetails: {}, currencyCollapsed: ['Fixture']})
    Object.assign(s.c.sections.skills.data, {other: [], collapsed: ['Weapons']})
  },
})
for (const reason of ['combat', 'closed', 'switched', 'other']) states['failed read: ' + reason] = s => {
  s.c.recipes = {}
  s.c.sections.readFailures = sec({rows: [{kind: 'recipes', id: 171, at: now - 100, reason}, {kind: 'scan', at: now - 50, reason}]})
}

const detail = ['bags', 'bank', 'mail', 'guildbank', 'skills', 'weaponskills', 'currencies', 'stable', 'gearsets', 'titles', 'statistics', 'statistics.boss',
  'flights', 'travel', 'hearthstone', 'location', 'collections', 'collections.toys', 'completedQuests', 'questieCompleted', 'savedRecipes', 'pvp', 'meta', 'auras',
  'played', 'repair', 'pet', 'stats', 'equipment', 'spellbook', 'actionbars', 'macros', 'progress', 'loot', 'loot.2589', 'vendors', 'vendors.2589', 'exploration']
const asks = [
  // Every view of every tool, so a new one is covered from its first day.
  ...tools.flatMap(tool => (tool.inputSchema.properties.view?.enum ?? []).map(view => [tool.name, {view,
    ...(['price', 'history', 'inventory'].includes(view) ? {item: '2453'} : {}), ...(view === 'chain' ? {quest: '90001'} : {})}])),
  ...detail.map(section => ['character', {view: 'detail', section}]),
  ...['ranged_crit', 'hit', 'dodge'].map(stat => ['character', {view: 'detail', stat}]),
  ['economy', {view: 'wealth', focus: 'cash'}], ['readiness', {view: 'raid', focus: 'hit'}],
  ...[{focus: 'cost', item: '13457'}, {profession: 'Cooking'}, {profession: 'Mining', focus: 'cost'}, {recipe: 'Cooking 1-300'}].map(args => ['economy', {view: 'craft', ...args}]),
]

// What a text asks for, and the procedures that explain it.
const topics = [
  [/\b(run|do|needs?) (an? |one )?(auctionator )?(alternate )?(full )?scan\b|\bfull scan (again|of this house has)|full scan (gives|would|identifies)/i, ['auction_scan', 'scan_detail', 'install', 'update_addon']],
  [/\b(open|visit to|reopen)( the| a)? mailbox/i, ['mailbox']],
  [/\bopen the guild bank|visit to the guild bank/i, ['guild_bank']],
  [/\bopen the bank\b|visit to the bank/i, ['bank']],
  [/\bstable master/i, ['stable']],
  [/\bflight master/i, ['flight_master']],
  [/\b(re)?open (the |a |each |its )?([\w ]+ )?(profession )?window|reopen the profession/i, ['recipes', 'gear_library', 'attune', 'expand', 'pvp', 'repair_vendor', 'vendor', 'ledger']],
  [/^install |\. install /i, ['install', 'helper_install']],
  [/\bupdate the (foreverlink )?addon/i, ['update_addon', 'helper_install']],
]
const actions = /\b(open|re-?open|install|update the|enable|log in|type|visit|expand|run a|scan|reload|restart|switch|enter|recheck|yet|summon|not been|not captured|needs?)\b/i
const missing = /^(unknown|unavailable|not_captured|partial|stopped|not_saved)$/

// Texts that mention an action or something unknown, but where no step of the player would change the answer.
const noStep = [
  [/there is nothing for the player to do now/, 'the game did not offer it in this login'],
  [/^(basis|notes?|text|excerpt|reagents|src|source|priceSource|sources?|omittedHint|detail|fields)$/, 'explains the data, a guide or a post', 'key'],
  [/^collector_unavailable$/, 'the diagnosis itself. The section says more'],
  [/^No recipe matched\.$|^No capture for the requested section$|^ForeverLink already read your learned recipes/, 'the question, not the data'],
  [/^Food cannot be told apart by name|owned items have no known name|^No cooldown observed\.$|^No recent NPC hits/, 'nothing to open or install'],
  [/^The realm region of this character is not known yet|^The exact reputation threshold/, 'not in the player’s hands'],
  [/^The game did not let addons read buffs/, 'read again by itself after combat'],
  [/^No talk with the quest giver|^No NPC dialogs recorded yet|^No battleground results yet/, 'recorded by playing'],
  [/^Not reported\. Threat needs/, 'recorded by playing with a current addon'],
  [/^Recheck .* before posting\.$/, 'a check at the moment of posting'],
  [/^No bind-on-equip items with a lowest|^No owner data for auction upgrades/, 'an extra of the farm report. Equipment value gives the steps'],
  [/^The capture is .* Uploads are on demand/, 'conditional advice. The connection decides, not the age'],
  [/just changed is missing, \/reload outside combat|Later changes may be missing/, 'only for a player who just changed something. The step is in the sentence'],
  [/^The game was closed at the helper’s last report/, 'a closed game is not a fault'],
  [/^The companion has never reported live data/, 'status adds the steps in mcp-core'],
]
const allowed = (text, key) => noStep.some(([pattern, , of]) => of === 'key' ? pattern.test(key) : pattern.test(text))
const marksIn = text => [...text.matchAll(/\uE000(\w+)/g)].map(row => row[1])
const reasonKeys = /why|reason|needs?|step|explain|nextAction|say|hint/i

// The problems of one answer before its marks are taken out, so each text answers for itself.
function problems(out) {
  const found = [], any = marksIn(JSON.stringify(out) ?? '').length > 0
  // near holds the marks of the texts beside this one: a why and its needs belong together.
  const walk = (value, path, near = [], covered = false) => {
    const key = path.split('.').filter(name => name !== '*').at(-1)
    if (typeof value === 'string') {
      const text = plain(value), own = marksIn(value), ids = own.length ? own : near
      for (const id of own) if (!procedureIds.includes(id)) found.push(`${path}: no procedure "${id}"`)
      if (!/\s/.test(text) || covered || allowed(text, key)) return
      if (!ids.length && actions.test(text)) found.push(`${path}: no steps for "${text}"`)
      for (const [pattern, wanted] of topics) if (pattern.test(text) && !wanted.some(id => ids.includes(id))) found.push(`${path}: ${wanted[0]} is not explained for "${text}"`)
      return
    }
    // The guide of another addon is optional, and its line stays short (check-guide-step.mjs).
    if (!value || typeof value !== 'object' || key === 'restedXp') return
    const texts = Object.entries(value).filter(([, text]) => typeof text === 'string')
    const marks = Array.isArray(value) ? near : texts.flatMap(([, text]) => marksIn(text))
    const nothing = texts.some(([, text]) => noStep[0][0].test(text))
    if (missing.test(value.status) || typeof value.needs === 'string') {
      const said = texts.filter(([key]) => reasonKeys.test(key)), whole = JSON.stringify(value)
      const fine = marksIn(whole).length || noStep[0][0].test(whole) || (said.length ? said.some(([key, text]) => allowed(plain(text), key)) : any)
      if (!fine) found.push(`${path}: ${value.status ?? 'needs'} without steps ${JSON.stringify(Object.fromEntries(said))}`)
    }
    for (const [key, row] of Object.entries(value)) walk(row, path + '.' + (Array.isArray(value) ? '*' : key), marks, nothing)
  }
  walk(out, '')
  return found
}

function* answers(state, lang) {
  const s = base()
  states[state](s)
  const input = {...assembleState(s.snapshot, s.live && projectLive(structuredClone(s.live)), s.db, s.more), farm: s.live?.farm, combat: s.live?.combat}
  if (s.gone) input.live.helperGone = true
  for (const [tool, given] of asks) {
    const args = {lang, ...given}
    yield {label: `${state} | ${tool} ${JSON.stringify(given)}`, name: resolveTool(tool, args), args, input}
  }
}

test('the guard itself notices a bare phrase, a wrong step and an unknown procedure', () => {
  assert.equal(problems({status: 'unknown', why: 'Run a full scan.'}).length, 3)
  assert.equal(problems({why: 'Open the bank once.' + steps('mailbox')}).length, 1)
  assert.equal(problems({why: 'Open the bank once.' + steps('no_such_step')}).length, 2)
  assert.equal(problems({status: 'unknown', value: null}).length, 1)
  assert.deepEqual(problems({status: 'unknown', why: 'Open the bank once.' + steps('bank')}), [])
})

test('every step that the code asks for has a procedure', () => {
  const folder = new URL('../server/', import.meta.url)
  let count = 0
  for (const file of readdirSync(folder).filter(file => file.endsWith('.mjs'))) {
    for (const [, inside] of readFileSync(new URL(file, folder), 'utf8').matchAll(/\bsteps\(([^()]*)\)/g)) {
      for (const [, id] of inside.matchAll(/'(\w+)(?::[^']*)?'/g)) {
        if (/^[A-Z]/.test(id) || id === 'id') continue // a profession in the condition, or the example in the module
        assert.ok(procedureIds.includes(id), `${file}: ${id}`)
        count++
      }
    }
  }
  assert.ok(count > 100)
})

test('every procedure has short steps, a wait and a sign that it worked, in both languages', () => {
  for (const id of procedureIds) for (const zh of [false, true]) {
    const row = procedure(id, id === 'install' || id === 'enable' ? ['Questie'] : [], zh)
    assert.ok(row.steps.length && row.goal && row.wait && row.worked, id)
    for (const text of [row.goal, row.wait, row.worked, ...row.steps]) {
      assert.equal(/[\u4e00-\u9fff]/.test(text), zh, `${id}: ${text}`)
      assert.doesNotMatch(text, /undefined|terminal|command prompt|powershell|终端|命令行|\/flk|ban-?safe|private server|私服/i)
      assert.ok(text.length < 260, `${id}: ${text}`)
    }
  }
})

test('a player who already restarted learns whether the helper was removed and how to install it again', () => {
  const {playerSteps} = withPlayerSteps({why: 'x' + steps('helper_restart', 'helper_reinstall', 'login', 'save')}, 'en')
  assert.deepEqual(playerSteps.procedures.map(row => row.id), ['helper_restart', 'helper_reinstall'])
  for (const id of ['helper_install', 'helper_update'])
    assert.deepEqual(withPlayerSteps({why: 'x' + steps(id, 'helper_restart', 'helper_reinstall')}, 'en').playerSteps.procedures.map(row => row.id), [id])
  for (const [zh, words] of [[false, [/already restarted/i, /Windows Security.*Virus & threat protection.*Protection history/, /not digitally signed/, /Defender removes it on some computers.*Keep your protection on/, /checksum.*github\.com\/hubeiqiao\/foreverlink\/releases\/tag\/v0\.4\.87[. ]/,
    /you decide/i, /wowforeverlink\.com\/download\/windows/, /Mac.*https:\/\/wowforeverlink\.com/, /support@wowforeverlink\.com/]],
  [true, [/已经重启/, /Windows 安全中心.*病毒和威胁防护.*保护历史记录/, /没有数字签名/, /Defender 在部分电脑上会删除.*保持杀毒防护开启/, /校验值.*github\.com\/hubeiqiao\/foreverlink\/releases\/tag\/v0\.4\.87[. ]/,
    /由你决定/, /wowforeverlink\.com\/download\/windows/, /Mac.*https:\/\/wowforeverlink\.com\/zh/, /support@wowforeverlink\.com/]]]) {
    const row = procedure('helper_reinstall', [], zh), text = [row.goal, ...row.steps].join('\n')
    // Setup before 0.4.81, run as administrator, left a helper that could not open its own files.
    for (const id of ['helper_reinstall', 'helper_update']) {
      const said = procedure(id, [], zh).steps.join('\n')
      assert.match(said, zh ? /以管理员身份运行/ : /Run as administrator/)
      // On an account without administrator rights setup would run as someone else and repair nothing.
      assert.match(said, zh ? /要求输入密码.*不要继续/ : /asks for a password instead.*do not continue/)
    }
    assert.match(procedure('helper_network', [], zh).steps.join('\n'), zh ? /重新打开/ : /turn your VPN.*back on/i)
    for (const word of words) assert.match(text, word)
    assert.doesNotMatch(text, /\bsafe\b|harmless|false positive|exclusion|allow on device|turn (?:it |protection )?off|disable|安全的|误报|排除|关闭(?:防护|保护|杀毒)|允许在设备/i)
  }
})

test('an AI app that is already connected is told to disconnect before it connects again', () => {
  for (const id of ['helper_install', 'choose_account']) {
    assert.match(procedure(id).steps.join('\n'), /ChatGPT[^]*Disconnect\. Then click Connect[^]*Approve on this computer[^]*Allow and connect/)
    assert.match(procedure(id, [], true).steps.join('\n'), /ChatGPT[^]*先断开，再点击「连接」[^]*在这台电脑上批准[^]*允许并连接/)
  }
  // The local page allows only a character that the game has saved, so the game comes first.
  const install = procedure('helper_install').steps
  assert.ok(install.findIndex(text => text.includes('/reload')) < install.findIndex(text => text.includes('Disconnect')))
  const {playerSteps} = withPlayerSteps({why: 'x' + steps('login', 'save', 'reload', 'first_save', 'choose_account')}, 'en')
  assert.deepEqual(playerSteps.procedures.map(row => row.id), ['first_save', 'choose_account'])
})

test('every answer about missing data carries the steps', () => {
  const found = new Map()
  for (const state of Object.keys(states)) for (const {label, name, args, input} of answers(state, 'en')) {
    let out
    try { out = executeTool(name, args, input, now) } catch { continue } // An invalid question has its own message.
    for (const problem of problems(out)) if (!found.has(problem)) found.set(problem, label)
  }
  assert.deepEqual([...found].slice(0, 20).map(row => row.join('   <- ')), [], `${found.size} texts without steps`)
})

test('an answer gives each procedure once, whole, near the top and without a leftover mark', () => {
  for (const lang of ['en', 'zh']) for (const state of Object.keys(states)) for (const {label, name, args, input} of answers(state, lang)) {
    let result
    try { result = callTool(name, args, input, now) } catch { continue }
    assert.doesNotMatch(JSON.stringify(result), /[\uE000\uE001]/, label)
    const {structuredContent: data, content: [{text}]} = result
    const {playerSteps, ...rest} = data
    assert.deepEqual(JSON.parse(text).playerSteps, playerSteps, label)
    if (!playerSteps) {
      assert.doesNotMatch(JSON.stringify(rest), /[Rr]un a full scan|Install Auctionator/, label)
      continue
    }
    assert.ok(Object.keys(data).indexOf('playerSteps') <= 1, label)
    assert.match(playerSteps.tell, /being asked|Unasked/)
    const ids = playerSteps.procedures.map(row => row.id)
    assert.equal(new Set(ids).size, ids.length, label)
    for (const row of playerSteps.procedures) assert.ok(procedureIds.includes(row.id) && row.steps.length, label)
    if (/[Rr]un a full scan/.test(JSON.stringify(rest))) assert.ok(ids.includes('auction_scan'), label)
  }
})

test('an answer without a gap stays as it was', () => {
  const data = {status: 'known', rows: [{item: 1, note: 'Fixture'}]}
  assert.equal(withPlayerSteps(data, 'en'), data)
  for (const {label, name, args, input} of answers('full', 'en')) {
    if (!/"price"|"cash"|"section":"location"/.test(label)) continue
    assert.equal(callTool(name, args, input, now).structuredContent.playerSteps, undefined, label)
  }
})
