#!/usr/bin/env node
// Creates the dedicated directory-review account on a ForeverLink Cloud host and uploads the synthetic demo character.
// Prints only the account ID: set it as CLOUD_REVIEW_ACCOUNT. The upload token stays in the private config file.
//
//   node scripts/review-account.mjs --origin https://mcp.wowforeverlink.com --config ~/foreverlink-review.config.json
//   node scripts/review-account.mjs --origin https://mcp.wowforeverlink.com --config ~/foreverlink-review.config.json --refresh
//
// --refresh uploads the fixture again with the saved account, which restarts its 90-day retention.
import {readFile, writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'

const project = fileURLToPath(new URL('..', import.meta.url))
const fail = message => { console.error(message); process.exit(1) }

const {values} = parseArgs({options: {origin: {type: 'string'}, config: {type: 'string'}, refresh: {type: 'boolean', default: false}}})
if (!values.origin || !values.config) fail('Usage: node scripts/review-account.mjs --origin <https://host> --config <new private config path> [--refresh]')
let origin
try { origin = new URL(values.origin).origin } catch { fail('Use the Cloud origin, like https://mcp.wowforeverlink.com.') }
const local = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin)
if (origin !== values.origin.replace(/\/$/, '') || (!origin.startsWith('https://') && !local)) {
  fail('Use the HTTPS Cloud origin without a path.')
}
const config = resolve(values.config.replace(/^~(?=\/)/, process.env.HOME ?? '~'))
// The review account must never share settings with a player's companion.
for (const shared of ['forever.config.json', 'cloud.forever.config.json']) {
  if (config === resolve(project, shared)) fail('Use a separate config file for the review account, not ' + shared + '.')
}

const demo = JSON.parse(await readFile(resolve(project, 'demo/character.json'), 'utf8'))
const documents = [['/snapshot', demo.snapshot], ['/questdb', demo.db], ['/live', demo.live], ['/live/market', demo.market]]
const headers = {'User-Agent': 'ForeverLink-review/1.0', Accept: 'application/json'}
const problem = async response => {
  let error = ''
  try { error = (await response.json()).error ?? '' } catch {}
  return `HTTP ${response.status}${error ? ' ' + error : ''}`
}

let token
if (values.refresh) {
  const saved = JSON.parse(await readFile(config, 'utf8').catch(() => fail('Could not read ' + config + '.')))
  if (saved.cloud_origin !== origin || typeof saved.cloud_token !== 'string') fail('That config has no account on ' + origin + '.')
  token = saved.cloud_token
} else {
  const created = await fetch(origin + '/v1/accounts', {method: 'POST', headers})
  if (created.status !== 201) fail('Account creation failed: ' + await problem(created))
  const body = await created.json()
  token = body.upload_token
  if (typeof token !== 'string' || token.length < 32) fail('Cloud did not return an upload credential.')
  // Same shape as a companion Cloud config, so `companion.py --config <file> --pair` and --delete-cloud-account work.
  const data = {mode: 'cloud', cloud_origin: origin, cloud_token: token, cloud_live_interval: body.live_interval_seconds ?? 30}
  await writeFile(config, JSON.stringify(data), {mode: 0o600, flag: 'wx'})
    .catch(error => fail(error.code === 'EEXIST' ? config + ' already exists. Use --refresh or a new path.' : 'Could not write ' + config + '.'))
}

for (const [path, document] of documents) {
  const response = await fetch(origin + path, {method: 'PUT', body: JSON.stringify(document),
    headers: {...headers, 'Content-Type': 'application/json', Authorization: 'Bearer ' + token}})
  if (response.status !== 204) fail(`Upload to ${path} failed: ${await problem(response)}`)
}
const account = token.split('.')[1]
if (!/^[\w-]{22}$/.test(account ?? '')) fail('The saved credential is not a ForeverLink upload token.')
console.log(account)
