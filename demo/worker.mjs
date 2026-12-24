import data from './character.json' with {type: 'json'}
import helperRelease from '../data/helper-release.json' with {type: 'json'}
import {assembleState, instructions, mergeMarket} from '../server/mcp-core.mjs'
import {tools} from '../server/tool-query.mjs'
import {handleMcp} from '../server/worker.mjs'
import {iconResponse} from '../server/icons.mjs'

const about = 'Uses a synthetic sample character. Install ForeverLink for your own character at https://github.com/hubeiqiao/foreverlink.'
const securitySchemes = [{type: 'noauth'}]
const live = {...data.live, heartbeat: {...data.live.heartbeat, companionVersion: helperRelease.version}}
const demo = {
  state: assembleState(data.snapshot, mergeMarket(live, data.market), data.db, {
    demo: true, region: 'US', farm: data.live.farm, combat: data.live.combat, raidPreparation: data.raidPreparation,
  }),
  now: data.now,
  instructions: about + ' ' + instructions,
  tools: tools.map(tool => ({
    ...tool, description: about + ' ' + tool.description, securitySchemes,
    _meta: {...tool._meta, securitySchemes},
  })),
}

export default {async fetch(request, env) {
  const headers = {'Cache-Control': 'no-store'}
  const url = new URL(request.url)
  if (env.DEMO_MODE !== '1') return new Response(null, {status: 404, headers})
  const icon = iconResponse(request.method, url.pathname)
  if (icon) return icon
  if (url.pathname !== '/mcp') return new Response(null, {status: 404, headers})
  const origin = request.headers.get('Origin')
  if (origin !== null && origin !== url.origin) return new Response(null, {status: 403, headers})
  const response = await handleMcp(request, env, demo)
  response.headers.set('Cache-Control', 'no-store')
  return response
}}
