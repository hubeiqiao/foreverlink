import {createHash} from 'node:crypto'
import {execFile, spawn} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp, readFile, readdir, rename, rm, writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {dirname, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import {Server} from '@modelcontextprotocol/sdk/server/index.js'
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
import {CallToolRequestSchema, ErrorCode, ListResourcesRequestSchema, ListToolsRequestSchema, McpError,
  ReadResourceRequestSchema} from '@modelcontextprotocol/sdk/types.js'
import {assembleState, callTool, cleanLive, instructions, keepRecipes, needsMarket, serverInfo} from './mcp-core.mjs'
import {mergeSavedBank, readableBank, savedBank} from './bank.mjs'
import {restoreCraftCooldowns} from './live-schema.mjs'
import {mergeHistories} from './history-schema.mjs'
import {capturedIdentity, describeCharacter, withProgress, observeChanges, withMarketCapture} from './character-records.mjs'
import {withForeverRecipe} from './forever-recipe-result.mjs'
import {preRaidRequest} from './pre-raid.mjs'
import {levelingRequest} from './leveling.mjs'
import {archiveScans, archiveStock, craftReportRequested, marketNotesRequested, marketScanTimes, observedCharacterName, withSiblingScans} from './live-tools.mjs'
import {withPublicMarket} from './public-market-results.mjs'
import {possibleCrafts} from './possible-crafts.mjs'
import {WuxianRecipeCache} from './wuxian-recipes.mjs'
import {compactArgumentError, compactScalar, compactView, loadCatalog, needsCatalog, needsEquipmentNames, needsNews, resolveTool, normalizeArguments, toolErrorMessage, toolNames, toolRouteError, tools} from './tool-query.mjs'
import {FARM_DAYS} from './farm-tools.mjs'
import {newsRegion} from './forever-news.mjs'
import {cardResources, readCardResource, returnsCharacterCard} from './character-card.mjs'
import {ArmoryCache, loadArmory} from './armory.mjs'
import {feedbackName, submitFeedback} from './feedback.mjs'
import {byteLength, clientFamily, outcomeOf, startMetric, timeoutError} from './usage-metrics.mjs'
import {localUsage} from './local-usage.mjs'

const {values: options} = parseArgs({options: {
  config: {type: 'string'}, 'state-dir': {type: 'string'}, 'no-companion': {type: 'boolean'}, health: {type: 'boolean'},
}})
const root = fileURLToPath(new URL('../', import.meta.url))
const configPath = resolve((options.config ?? resolve(root, 'forever.config.json')).replace(/^~(?=\/|\\)/, homedir()))
const config = await readJson(configPath) ?? {}
const stateDir = resolve(dirname(configPath), (options['state-dir'] ?? config.state_dir ?? '.forever-state')
  .replace(/^~(?=\/|\\)/, homedir()))
const python = config.python ?? process.env.FOREVER_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3')

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw Error('Could not read ForeverLink’s local JSON state.')
  }
}

// Older catalog files can be used with --no-companion. Read the installed names and enchants once per process.
let localNames
function readLocalNames() {
  if (options['state-dir'] && !options.config) return null
  const command = python.replace(/^~(?=\/|\\)/, homedir())
  return localNames ??= promisify(execFile)(command, [resolve(root, 'companion', 'name_catalog.py'), configPath],
    {maxBuffer: 8 * 1024 * 1024, timeout: 15000, windowsHide: true, env: {...process.env, PYTHONDONTWRITEBYTECODE: '1'}})
    .then(({stdout}) => JSON.parse(stdout)).catch(() => null)
}

async function uploadFailure(target) {
  if (typeof target !== 'string' || !/^[a-f0-9]{12}$/.test(target)) return
  const failures = await Promise.all(['live', 'market', 'snapshot', 'questdb'].map(async endpoint => {
    const detail = await readJson(resolve(stateDir, `cloud-pause.${target}.${endpoint}.json`))
    if (!Number.isFinite(detail?.at) || typeof detail.error !== 'string' || !/^[a-zA-Z_]{1,40}$/.test(detail.error)) return
    const {status, error, at, retryAt} = detail
    return {endpoint, error, at, ...(Number.isInteger(status) ? {status} : {}),
      ...(Number.isFinite(retryAt) ? {retryAt} : {})}
  }))
  return failures.filter(Boolean).sort((a, b) => b.at - a.at)[0]
}

// Keep one selected record per character, scoped to the companion's account hash.
// Never promote arbitrary siblings from a legacy multi-character save.
const lastWritten = new Map()
const localScope = id => typeof id === 'string' && /^([a-f0-9]{8})-[a-f0-9]{8}$/.exec(id)?.[1]
const archivePath = id => resolve(stateDir, 'character-' + id + '.json')
const readMarket = archivedId => readJson(archivedId ? archivePath(archivedId + '-market') : resolve(stateDir, 'live-market.json'))

// Persist the selected record before returning its id, even if the server exits
// before the next login. Independent market files keep scalar reads inexpensive.
async function saveLocal(id, value) {
  const body = JSON.stringify(value)
  const digest = createHash('sha256').update(body).digest('hex')
  if (lastWritten.get(id) === digest) return
  const staging = await mkdtemp(resolve(stateDir, '.character-'))
  try {
    const file = resolve(staging, 'record')
    await writeFile(file, body, {mode: 0o600})
    await rename(file, archivePath(id))
    lastWritten.set(id, digest)
  } finally { await rm(staging, {recursive: true, force: true}) }
}

async function localSelection(name, args, saved, live, market, cache, renderCard) {
  const active = live?.currentCharacter
  const current = active && Object.hasOwn(live?.characters ?? {}, active) ? active : saved?.characters?.[0]?.id
  const scope = localScope(current)
  const character = saved?.characters?.find(row => row.id === current)
  const snapshot = character ? {...saved, characters: [character]} : null
  // A helper that has seen another character log in drops currentCharacter but still holds only this
  // character's record until it switches. Keep reading and archiving it.
  const owned = current && (active ?? current) === current && Object.hasOwn(live?.characters ?? {}, current)
  const state = live && {...live, currentCharacter: current ?? null,
    characters: owned ? {[current]: live.characters[current]} : {}}
  const selected = {snapshot, live: state, market}
  const profile = () => cache && loadArmory(name, args, cache, {hasAddon: Boolean(current), renderCard})
  if (!scope || options.health) return {...selected, current, armory: await profile()}
  const load = async id => {
    const row = await readJson(archivePath(id))
    return row?.id === id && (!row.snapshot || row.snapshot.characters?.[0]?.id === id) &&
      (!row.live || row.live.currentCharacter === id) ? row : null
  }
  // Even a present bank can be an old helper's unreadable or out-of-order capture.
  const archived = await load(current)
  const previous = archived?.live?.characters?.[current]
  const prior = previous?.sections
  const row = owned ? state.characters[current] : {}
  restoreCraftCooldowns(row, previous, row, true)
  if (owned && row.sections) {
    keepRecipes(cleanLive(state, archived?.live), archived?.live)
    mergeHistories(row, previous)
    if (!row.sections.mail && prior?.mail) row.sections.mail = prior.mail
  } else if (readableBank(prior?.bank) || prior?.guildbank) {
    // Preserve a fresh heartbeat when restoring this owner's banks and any saved timers.
    row.sections ??= {}
    if (readableBank(prior.bank)) row.sections.bank = prior.bank
    if (prior.bankLayout) row.sections.bankLayout = prior.bankLayout
    if (prior.guildbank) row.sections.guildbank = prior.guildbank
    selected.live = {...state, currentCharacter: current, characters: {[current]: row}}
  } else if (!owned && row.sections?.craftCooldowns) {
    selected.live = {currentCharacter: current, characters: {[current]: row}, archived: true}
  }
  if (!snapshot && savedBank(archived?.snapshot?.characters?.[0])) {
    // latest.json still belongs to another character. Retain only this owner's bank.
    selected.snapshot = {characters: [{id: current}], savedUTC: {}, markets: {}}
  }
  if (selected.snapshot) mergeSavedBank(selected.snapshot, archived?.snapshot)
  selected.identity = archived
    ? observeChanges(archived.identity, archived.snapshot, prior?.player, character ?? null, row.sections?.player?.data ?? null)
    : capturedIdentity(snapshot, row.sections?.player)
  await saveLocal(current, {id: current, snapshot: selected.snapshot, live: selected.live, identity: selected.identity})
  if (market?.scans?.[current] || market?.priceHistory?.[current]) {
    await saveLocal(current + '-market', {scans: {[current]: market.scans?.[current]},
      priceHistory: {[current]: market.priceHistory?.[current]}, historyCoverage: {[current]: market.historyCoverage?.[current]}})
  }
  const alt = args.id !== current && localScope(args.id) === scope ? await load(args.id) : null
  const armory = alt ? undefined : await profile()
  if (alt && (needsMarket.has(name) || preRaidRequest(name, args))) alt.market = await readMarket(args.id)
  const progress = (record, live) => name === 'summary' ? withProgress(record, live?.characters?.[record?.id]) : record
  const knownCharacters = name === 'summary' || name === 'live_status'
    ? [progress(describeCharacter(selected.snapshot, selected.live, selected.identity), selected.live)] : undefined
  const otherNames = (args.id && args.id !== current && !alt) || armory?.status === 'known' ? [] : undefined
  const altStock = levelingRequest(name, args) ? [] : null
  if (altStock && alt) altStock.push(archiveStock(current, selected.snapshot, selected.live, selected.identity))
  // Prices can come from another character's scan of the same auction house.
  const scanRows = !options.health && (name === 'whoami' || needsMarket.has(name) || preRaidRequest(name, args)) && !compactScalar(name, args) ? [] : null
  const scansOf = async (id, row, prices) => archiveScans(id, row.snapshot, withMarketCapture(row.live, prices, id), row.identity)
  if (scanRows && alt) scanRows.push(await scansOf(current, selected, market ?? await readMarket()))
  if (knownCharacters || otherNames || altStock || scanRows) {
    for (const file of (await readdir(stateDir)).sort()) {
      const id = /^character-([a-f0-9]{8}-[a-f0-9]{8})\.json$/.exec(file)?.[1]
      if (localScope(id) !== scope || id === current) continue
      const row = await load(id)
      if (!row) continue
      if (altStock && id !== alt?.id) altStock.push(archiveStock(id, row.snapshot, row.live, row.identity))
      if (scanRows && id !== alt?.id) scanRows.push(await scansOf(id, row, await readMarket(id)))
      knownCharacters?.push(progress(describeCharacter(row.snapshot, row.live, row.identity), row.live))
      otherNames?.push(observedCharacterName(row.live?.characters?.[id], row.snapshot?.characters?.[0]))
    }
  }
  const chosen = alt ?? selected
  return {...chosen, ...(scanRows ? {snapshot: withSiblingScans(chosen.snapshot, scanRows)} : {}), current, knownCharacters, altStock, otherNames, armory}
}

const readNews = region => readJson(resolve(stateDir, `forever-news-${region}.json`)).catch(() => null)

async function readState(name, now, args = {}, renderCard = false, cache) {
  const lang = args.lang ?? 'zh'
  const scalar = compactScalar(name, args)
  const [savedSnapshot, currentLive, catalog, currentMarket] = await Promise.all([
    readJson(resolve(stateDir, 'latest.json')),
    readJson(resolve(stateDir, 'live-state.json')),
    (renderCard || (!scalar && loadCatalog(name))) ? readJson(resolve(stateDir, 'catalog.json')) : null,
    !scalar && (needsMarket.has(name) || preRaidRequest(name, args)) ? readMarket() : null,
  ])
  const cloudUpload = name === 'whoami' || name === 'live_status' ? await uploadFailure(currentLive?.cloudTarget) : undefined
  if (currentLive) delete currentLive.cloudTarget
  const {snapshot, live, market, current, knownCharacters, altStock, identity, otherNames, armory} =
    await localSelection(name, args, savedSnapshot, currentLive, currentMarket, cache, renderCard)
  const owner = snapshot?.characters?.[0]?.id ?? live?.currentCharacter
  const scanTimes = name === 'whoami' && owner && !options.health
    ? marketScanTimes(await readMarket(owner === current ? null : owner), owner) : undefined
  let liveState = withMarketCapture(live, market, owner)
  if (liveState && owner !== current) liveState = {...liveState, archived: true}
  function history(kind, rows) {
    const captured = live?.[kind]
    const events = captured?.id === owner ? captured?.[rows] ?? [] : []
    return {id: owner ?? null, [rows]: events.filter(event => event.eventTime >= now - FARM_DAYS * 86400 && event.eventTime <= now + 60)}
  }
  const farm = history('farm', 'events')
  const combat = history('combat', 'encounters')
  const histories = Object.fromEntries([['farm', farm.events], ['combat', combat.encounters]].map(([kind, rows]) => [
    kind, {count: rows.length, as_of: rows.length ? new Date(rows.at(-1).eventTime * 1000).toISOString() : null},
  ]))
  const area = (snapshot?.region ?? live?.region ?? 'US').toUpperCase()
  const region = newsRegion(area)
  const craft = marketNotesRequested(name,snapshot,live) && ['US', 'EU'].includes(area)
  const news = !scalar && (needsNews.has(name) || craft) ? await readNews(region) : null
  const needsNames = !scalar && (lang !== 'zh' || craft) && needsCatalog(name) && !catalog?.names
  const needsEnchants = !scalar && needsEquipmentNames.has(name) && !catalog?.names?.enchants
  const names = needsNames || needsEnchants ? await readLocalNames() : null
  const db = names ? {...catalog, names: {...names, ...catalog?.names}} : catalog
  const input = assembleState(snapshot, liveState, db, {farm, combat, histories, scanTimes, news, cloudUpload,
    current, knownCharacters, altStock, identity, otherNames, armory})
  // Pending batches are applied through the retained history fields, as in the Worker.
  if (input.live) {
    delete input.live.farm
    delete input.live.combat
  }
  return input
}

async function main() {
  if (options.health) {
    const now = Date.now() / 1000
    const input = await readState('whoami', now)
    const character = input.snapshot?.characters?.find(row => row.id === input.owner)
    const saved = typeof character?.job === 'string' && character.job.trim() !== '' &&
      Number.isSafeInteger(character.level) && character.level > 0
    const capture = input.live?.characters?.[input.owner]?.sections?.player
    const liveLog = capture?.source === 'general.log'
    const heartbeat = input.live?.heartbeat
    const game = heartbeat?.gameRunning === false ? 'closed' : heartbeat?.gameRunning === true ? 'running' : 'unknown'
    const heartbeatAge = now - (heartbeat?.at ?? 0)
    const freshHeartbeat = heartbeatAge >= -60 && heartbeatAge < 150
    const captureAge = now - capture?.eventTime
    const recentCapture = captureAge >= -60 && captureAge < 330
    const staleCapture = Number.isFinite(captureAge) && captureAge >= 330
    // The addon deduplicates unchanged player records but sends periodic beats for that character.
    const beat = input.live?.characters?.[input.owner]?.sections?.beat
    const beatAge = beat?.source === 'general.log' ? now - beat.eventTime : NaN
    const activeBeat = game === 'running' && liveLog && beatAge >= -60 && beatAge < 330 && beatAge <= captureAge
    const closedWithStaleCapture = game === 'closed' && staleCapture
    const livePlayer = liveLog && (recentCapture || activeBeat) && typeof capture.data?.class === 'string' &&
      capture.data.class.trim() !== '' && Number.isSafeInteger(capture.data.level) && capture.data.level > 0
    const resolved = saved || livePlayer
    console.log(JSON.stringify({snapshot: saved, character: resolved ? 'resolved' : 'unresolved', game,
      capture: staleCapture ? 'stale' : liveLog ? 'live-log' : capture ? 'saved-variables' : 'missing',
      captureAgeSeconds: Number.isFinite(captureAge) ? Math.max(0, Math.round(captureAge)) : null,
      addonHeartbeatAgeSeconds: Number.isFinite(beatAge) ? Math.max(0, Math.round(beatAge)) : null,
      companionHeartbeat: freshHeartbeat, cloudUpload: input.cloudUpload,
      ...(saved && freshHeartbeat && closedWithStaleCapture ? {hint: 'Log in and run /reload for a fresh capture.'} : {})}))
    if (input.cloudUpload || !resolved || !freshHeartbeat || (!recentCapture && !activeBeat && !closedWithStaleCapture)) process.exitCode = 1
    return
  }

  let companion
  function stopCompanion() { if (companion?.exitCode === null && !companion.killed) companion.kill() }
  if (!options['no-companion'] && !options['state-dir']) {
    const command = python.replace(/^~(?=\/|\\)/, homedir())
    companion = spawn(command, [resolve(root, 'companion', 'companion.py'), '--local', '--config', configPath],
      {stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true, env: {...process.env, FOREVER_NEWS_NODE: process.execPath}})
    companion.on('error', () => console.error('Could not start Python. Set python to its absolute path in forever.config.json.'))
    companion.on('exit', code => { if (code) console.error('Companion exited. Check ForeverLink’s setup and restart the MCP server.') })
  }
  const armoryPath = resolve(stateDir, 'armory.json')
  const armory = new ArmoryCache({read: () => readJson(armoryPath),
    async write(value) {
      const staging = await mkdtemp(resolve(stateDir, '.armory-'))
      const replacement = resolve(staging, 'record.json')
      try {
        await writeFile(replacement, JSON.stringify(value), {mode: 0o600})
        await rename(replacement, armoryPath)
      } finally { await rm(staging, {recursive: true, force: true}) }
    }})
  await armory.migrate().catch(() => {})
  const usage = localUsage(stateDir)
  const recipes = new WuxianRecipeCache()
  const server = new Server(serverInfo, {capabilities: {tools: {}, resources: {}}, instructions})
  server.setRequestHandler(ListToolsRequestSchema, () => ({tools}))
  server.setRequestHandler(ListResourcesRequestSchema, () => ({resources: cardResources}))
  server.setRequestHandler(ReadResourceRequestSchema, ({params}) => {
    const result = readCardResource(params.uri)
    if (!result) throw new McpError(ErrorCode.InvalidParams, 'Unknown resource')
    return result
  })
  server.setRequestHandler(CallToolRequestSchema, async ({params}) => {
    const args = normalizeArguments(params.name, params.arguments ?? {})
    const metric = startMetric(params.name, args, clientFamily(server.getClientVersion()?.name), usage.record)
    const name = resolveTool(params.name, args)
    if (name === feedbackName) {
      const reply = await submitFeedback(args, {toolNames, serverVersion: serverInfo.version, save: usage.feedback})
      metric.finish(outcomeOf(reply), reply.result ? byteLength(JSON.stringify(reply.result)) : 0)
      if (reply.error) throw new McpError(reply.error.code, reply.error.message)
      return reply.result
    }
    try {
      if (!name) throw new McpError(ErrorCode.InvalidParams, toolRouteError(params.name, args))
      const problem = compactArgumentError(name, args)
      if (problem) throw new McpError(ErrorCode.InvalidParams, problem)
      const now = Date.now() / 1000
      const renderCard = !compactView(name, args) && returnsCharacterCard(params.name)
      const input = await readState(name, now, {lang: 'en', ...args}, renderCard, armory)
      const loadMarketNotes = () => {
        const area = (input.snapshot?.region ?? input.live?.region ?? 'US').toUpperCase()
        return ['US','EU'].includes(area) ? readNews(area) : null
      }
      const base = await withForeverRecipe(callTool, request => recipes.resolve(request), name, args, input, now, {renderCard, loadMarketNotes})
      // Reuse the journal file without a public-market fetcher on stdio.
      const result = name === 'craft_plan' && craftReportRequested(args) && (input.news || possibleCrafts(base))
        ? await withPublicMarket(base, name, args, input, null, null, now * 1000) : base
      metric.finish(outcomeOf({result}), byteLength(JSON.stringify(result)))
      return result
    } catch (error) {
      const timedOut = timeoutError(error)
      metric.finish(timedOut ? 'timeout' : String(ErrorCode.InvalidParams))
      if (error instanceof McpError) throw error
      throw new McpError(ErrorCode.InvalidParams, timedOut ? 'The read timed out. Retry the same tool call.' : toolErrorMessage(error))
    }
  })
  server.onclose = stopCompanion
  process.stdin.once('end', () => { stopCompanion(); void server.close() })
  process.once('SIGTERM', () => { stopCompanion(); void server.close() })
  await server.connect(new StdioServerTransport())
}

await main().catch(() => {
  console.error('ForeverLink startup or health check failed.')
  process.exitCode = 1
})
