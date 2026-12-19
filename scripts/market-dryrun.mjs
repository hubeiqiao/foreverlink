#!/usr/bin/env node
// Local, read-only rehearsal. Finish all public I/O before opening any owner file.
// The companion already combines ah-scans and ah-history into live-market.json.
import {readFile, writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {withMarketCapture} from '../server/character-records.mjs'
import {expandProvenance} from '../server/evidence.mjs'
import {withForeverRecipe} from '../server/forever-recipe-result.mjs'
import {refreshNews} from '../server/forever-news.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'
import {parseReferenceCsv, referenceUrl, USER_AGENT} from '../server/reference-prices.mjs'
import {normalizeArguments, resolveTool} from '../server/tool-query.mjs'

const sections = ['stable', 'opportunities', 'risks', 'impactChains', 'researchHints']
class PublicError extends Error {}

async function publicData(region, now, fetchImpl) {
  const url = referenceUrl(region)
  const prices = async () => {
    const res = await fetchImpl(url, {headers:{'User-Agent':USER_AGENT, Accept:'text/csv'},
      signal:AbortSignal.timeout(15000), redirect:'error'})
    if (!res.ok) throw new PublicError('TSM CSV HTTP ' + res.status)
    const doc = parseReferenceCsv(await res.text())
    if (!doc || Date.parse(doc.updatedAt) > now + 60000) throw new PublicError('Invalid TSM CSV or timestamp')
    return {region, doc}
  }
  // A1 still applies its robots policy, staff check, parsing and date limits.
  // No discovery, extra post pages, fallback seed, disk cache or user queries.
  const news = async () => {
    let failure = 'Official topic unavailable'
    const cache = await refreshNews({region, now, state:{market:[]}, save:() => {},
      fetcher: async (target, init) => {
        const {pathname} = new URL(target)
        if (!['/robots.txt','/en/wow/t/2403040.json'].includes(pathname)) return new Response(null, {status:304})
        const response = await fetchImpl(target, init)
        if (!response.ok) failure = 'Official forum ' + pathname + ' HTTP ' + response.status
        return response
      }})
    if (!cache.checkedAt) throw new PublicError(failure)
    return cache
  }
  const [referencePrices, cache] = await Promise.all([prices(), news()])
  return {referencePrices, news:cache}
}

async function localInput(state, region, sources) {
  const read = async file => JSON.parse(await readFile(resolve(state,file), 'utf8'))
  const [saved, live, market, db] = await Promise.all(
    ['latest.json','live-state.json','live-market.json','catalog.json'].map(read))
  // Same current-character selection as local-mcp, without archiving or
  // launching the helper. Never consult adjacent accounts or the game folder.
  const active = live?.currentCharacter
  const current = active && Object.hasOwn(live?.characters ?? {}, active) ? active : saved?.characters?.[0]?.id
  const character = saved?.characters?.find(c => c.id === current)
  const owned = current && (active ?? current) === current && Object.hasOwn(live?.characters ?? {}, current)
  if (!character && !owned) throw Error('No current capture')
  const snapshot = character ? {...saved, region, characters:[character]} : null
  const selected = live && {...live, region, currentCharacter:current, characters:owned ? {[current]:live.characters[current]} : {}}
  if (selected) {
    delete selected.cloudTarget
    delete selected.farm
    delete selected.combat
  }
  return assembleState(snapshot, withMarketCapture(selected, market, current), db, {...sources, current})
}

async function readReport(input, lang, now) {
  const args = normalizeArguments('economy', {view:'craft', lang})
  const name = resolveTool('economy', args)
  const start = performance.now()
  const base = await withForeverRecipe(callTool, null, name, args, input, now / 1000)
  // Observe the final ranking in memory. Nothing from this audit is added
  // to either MCP representation, and no raw account objects are retained.
  const candidates = []
  const result = await withPublicMarket(base, name, args, input, null, null, now, row => candidates.push(row))
  const wire = JSON.stringify({jsonrpc:'2.0', id:1, result})
  const elapsedMs = Math.round((performance.now() - start) * 100) / 100
  const responseBytes = Buffer.byteLength(wire)
  const block = expandProvenance(result.structuredContent).sellRecommendations
  const reportBytes = Buffer.byteLength(JSON.stringify(result.structuredContent.sellRecommendations))
  if (!block || reportBytes > 20_000 || responseBytes > 48 * 1024) throw Error('Missing or oversized report')
  const rejected = candidates.filter(r => r.reason)
  const rejectionCounts = {}
  for (const r of rejected) rejectionCounts[r.reason] = (rejectionCounts[r.reason] ?? 0) + 1
  const diagnostics = {evaluated:candidates.length, stableQualified:candidates.length - rejected.length,
    withFiveLocalDays:candidates.filter(r => r.localDays >= 5).length,
    maxLocalDays:Math.max(0, ...candidates.map(r => r.localDays)), rejectionCounts,
    topRejected:rejected.sort((a,b) => (b.profitPerDayCopper ?? -Infinity) - (a.profitPerDayCopper ?? -Infinity) ||
      a.item - b.item).slice(0,10)}
  const report = Object.fromEntries(sections.map(key => [key,block[key]]))
  const counts = Object.fromEntries(sections.map(key => [key,report[key].length]))
  return {...report, changesBasis:block.changesBasis, basis:block.basis,
    ...(block.researchTruncated ? {researchTruncated:true} : {}), counts, diagnostics, reportBytes, responseBytes, elapsedMs}
}

export async function dryRun({state, region = 'us', now = Date.now(), fetchImpl = fetch}) {
  if (!state || region.toUpperCase() !== 'US') throw new PublicError('Expected --state <dir> --region us')
  const area = region.toUpperCase()
  const sources = await publicData(area, now, fetchImpl)
  const input = await localInput(state, area, sources)
  return {zh:await readReport(input,'zh',now), en:await readReport(input,'en',now)}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const {values} = parseArgs({options:{state:{type:'string'},region:{type:'string'},'output-dir':{type:'string'}}})
    const reports = await dryRun(values)
    if (!values['output-dir']) console.log(JSON.stringify(reports,null,2))
    else for (const [lang, report] of Object.entries(reports)) {
      await writeFile(resolve(values['output-dir'], 'dryrun-' + lang + '.json'), JSON.stringify(report,null,2) + '\n', {mode:0o600})
    }
  } catch (error) {
    // A JSON parser or file-system error can contain raw owner data.
    const reason = error instanceof PublicError ? error.message : 'Unable to load public sources or process local state'
    console.error(reason)
    process.exitCode = 1
  }
}
