#!/usr/bin/env node
import assert from 'node:assert/strict'
import {randomInt} from 'node:crypto'
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'

const character = 'synthetic-uptime'
const auth = value => ({Authorization: 'Bearer ' + value})

// Use an account and OAuth client created exclusively for uptime checks.
export async function probe(config, saveCredentials, fetchImpl = fetch, now = Date.now) {
  const {origin, uploadToken, refreshToken, clientId, clientSecret} = config
  if (new URL(origin).origin !== origin || !origin.startsWith('https:') ||
      !uploadToken || !refreshToken || !clientId) throw Error('Invalid synthetic probe configuration')
  const request = (path, init = {}) => fetchImpl(origin + path, {...init, redirect: 'manual', signal: AbortSignal.timeout(6000)})
  const checkReady = await request('/readyz')
  if (!checkReady.ok) throw Error('Readiness probe returned HTTP ' + checkReady.status)
  const form = new URLSearchParams({client_id: clientId, grant_type: 'refresh_token', refresh_token: refreshToken,
    ...(config.clientSecretPost && clientSecret ? {client_secret: clientSecret} : {})})
  const upload = await request('/token', {method: 'POST', body: form, headers: {
    ...(!config.clientSecretPost && clientSecret ? {Authorization: 'Basic ' +
      Buffer.from(encodeURIComponent(clientId) + ':' + encodeURIComponent(clientSecret)).toString('base64')} : {}),
  }})
  if (!upload.ok) throw Error('OAuth refresh returned HTTP ' + upload.status)
  const tokens = await upload.json()
  if (!tokens.refresh_token || !tokens.access_token) throw Error('OAuth refresh response lacks credentials')
  const updated = {...config, refreshToken: tokens.refresh_token}
  await saveCredentials(updated)

  const at = now() / 1000
  const expected = randomInt(100_000, 999_999)
  const live = {version: 1, currentCharacter: character, updatedAt: at, heartbeat: {at, gameRunning: false},
    characters: {[character]: {sections: {repair: {eventTime: at, data: {copper: expected}}}}}}
  const saved = await request('/live', {method: 'PUT', headers: {...auth(uploadToken), 'Content-Type': 'application/json',
    'X-ForeverLink-Game-Closed': '1', 'X-ForeverLink-Key-Renewal': '1'}, body: JSON.stringify(live)})
  if (saved.status !== 204) throw Error('Synthetic capture returned HTTP ' + saved.status)
  const replacement = saved.headers.get('X-ForeverLink-Upload-Token')
  if (replacement) await saveCredentials({...updated, uploadToken: replacement})
  const toolsCall = async view => {
    const response = await request('/mcp', {method: 'POST', headers: {...auth(tokens.access_token), 'Content-Type': 'application/json'},
      body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name: 'character', arguments: {view}}})})
    if (!response.ok) throw Error('MCP returned HTTP ' + response.status)
    const body = await response.json()
    if (body.error || body.result?.isError || body.id !== 1 || !body.result?.structuredContent) {
      throw Error('Synthetic tool call failed')
    }
    return body.result.structuredContent
  }
  const detail = await toolsCall('detail')
  const status = await toolsCall('status')
  assert.equal(detail.live?.repair?.copper, expected, 'Synthetic capture value mismatch')
  const capturedAt = Date.parse(status.feed?.uploadedAt)
  const age = now() - capturedAt
  assert.ok(Number.isFinite(age) && age >= 0 && age < 15_000, 'Synthetic capture is stale')
  return {status: 'ok', captureAgeSeconds: Math.round(age / 1000)}
}

async function main(path) {
  if (!path) throw Error('Set FOREVERLINK_PROBE_CONFIG to a private JSON credential file')
  const lock = path + '.lock'
  await mkdir(lock, {mode: 0o700})
  try {
    const config = JSON.parse(await readFile(path, 'utf8'))
    const result = await probe(config, async updated => {
      const temp = lock + '/next.json'
      await writeFile(temp, JSON.stringify(updated) + '\n', {mode: 0o600, flag: 'wx'})
      await rename(temp, path)
    })
    console.log(JSON.stringify(result))
  } finally { await rm(lock, {recursive: true, force: true}) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(process.env.FOREVERLINK_PROBE_CONFIG) }
  catch (error) {
    const message = /^(?:Readiness probe returned HTTP|OAuth refresh returned HTTP|Synthetic capture returned HTTP|MCP returned HTTP) \d{3}$/.test(error.message)
      ? error.message : 'Synthetic probe failed. Check credentials, capture and connectivity.'
    console.error(message)
    process.exitCode = 1
  }
}
