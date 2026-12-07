import {spawnSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile} from 'node:fs/promises'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parse} from 'smol-toml'

const root = dirname(fileURLToPath(import.meta.url))
const configFile = join(root, 'forever.config.json')
const template = join(root, 'wrangler.example.toml')
const wranglerFile = join(root, 'wrangler.toml')
const placeholder = '0'.repeat(32)
const args = process.argv.slice(2)
const wranglerCli = join(root, 'node_modules/wrangler/bin/wrangler.js')

function wrangler(args, {visible = false, config = wranglerFile} = {}) {
  const result = spawnSync(process.execPath, [wranglerCli, ...args, '--config', config], {
    cwd: root, encoding: 'utf8', stdio: visible ? 'inherit' : 'pipe', windowsHide: true,
    env: {...process.env, WRANGLER_LOG_PATH: join(root, '.wrangler', 'logs') + '/', WRANGLER_SEND_METRICS: 'false'},
  })
  if (result.error || result.status !== 0) throw Error(`Wrangler failed at ${args.slice(0, 2).join(' ')}. Check your account, configuration and network.`)
  return result.stdout ?? ''
}

async function read(path) {
  try { return await readFile(path, 'utf8') }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
}

async function replacePrivate(path, contents) {
  const temp = path + '.' + randomBytes(8).toString('hex') + '.tmp'
  try {
    await writeFile(temp, contents, {mode: 0o600, flag: 'wx'})
    await rename(temp, path)
  } finally {
    await rm(temp, {force: true})
  }
}

async function prepareNamespace(raw, config) {
  const binding = config.kv_namespaces?.find(row => row.binding === 'OAUTH_KV')
  if (!binding || !/^[a-f0-9]{32}$/i.test(binding.id)) throw Error('Set the OAUTH_KV namespace binding in wrangler.toml.')
  if (binding.id !== placeholder) return
  const title = `${config.name}-OAUTH_KV`
  const list = () => JSON.parse(wrangler(['kv', 'namespace', 'list']))
  let namespace = list().find(row => row.title === title)
  if (!namespace) {
    wrangler(['kv', 'namespace', 'create', title, '--no-update-config'])
    namespace = list().find(row => row.title === title)
  }
  if (!/^[a-f0-9]{32}$/i.test(namespace?.id ?? '')) {
    throw Error('Set OAUTH_KV to the created namespace ID in wrangler.toml, then rerun.')
  }
  const pattern = new RegExp(`(binding\\s*=\\s*["']OAUTH_KV["'][^\\S\\r\\n]*\\r?\\n[ \\t]*id\\s*=\\s*["'])${placeholder}(?=["'])`)
  const updated = raw.replace(pattern, (_, prefix) => prefix + namespace.id)
  if (updated === raw) throw Error('Keep the template’s OAUTH_KV binding and ID on consecutive lines or set its ID manually.')
  await replacePrivate(wranglerFile, updated)
}

async function deploy() {
  if (args.length === 1 && args[0] === '--dry-run') {
    wrangler(['deploy', '--dry-run', '--outdir', '.wrangler/dry-run'], {config: template, visible: true})
    return
  }
  if (args.length) throw Error('Use npm run deploy or npm run deploy -- --dry-run.')
  const raw = await read(wranglerFile)
  if (raw === null) {
    await copyFile(template, wranglerFile)
    console.log('Created wrangler.toml. Set your Worker name, HTTPS origin, and OAuth owner ID, then rerun.')
    return
  }
  const config = parse(raw)
  const origin = config.vars?.OAUTH_ORIGIN
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(config.name ?? '') ||
      !/^https:\/\/[a-z0-9.-]+$/.test(origin ?? '') || origin.endsWith('.your-subdomain.workers.dev') ||
      !config.vars?.OAUTH_OWNER_ID) {
    throw Error('Set name, OAUTH_ORIGIN and OAUTH_OWNER_ID in wrangler.toml first.')
  }
  if (origin.endsWith('.workers.dev') && !new URL(origin).hostname.startsWith(config.name + '.')) {
    throw Error('OAUTH_ORIGIN must match the Worker name and your workers.dev subdomain.')
  }
  let signedIn = false
  try { signedIn = JSON.parse(wrangler(['whoami', '--json'])).loggedIn === true } catch {}
  if (!signedIn) {
    throw Error('Sign in with npx wrangler login, then rerun npm run deploy.')
  }
  console.log('Wrangler sign-in checked.')
  await prepareNamespace(raw, config)

  const previous = JSON.parse(await read(configFile) ?? '{}')
  if (previous.worker_origin && previous.worker_origin !== origin) {
    throw Error('The private config already points to another Worker. Use a separate checkout or update the private config first.')
  }
  const generated = () => randomBytes(32).toString('base64url')
  const writeToken = previous.write_token ?? generated()
  const ownerToken = previous.owner_token ?? generated()
  if ([writeToken, ownerToken].some(value => typeof value !== 'string' || value.length < 32 || value.length > 256) ||
      writeToken === ownerToken) throw Error('Set separate valid write_token and owner_token values in your private config.')

  // Keep the keys for a retry even if the deployment fails. Switch modes only after success.
  const configured = {...previous, worker_origin: origin, write_token: writeToken, owner_token: ownerToken}
  await replacePrivate(configFile, JSON.stringify(configured, null, 2) + '\n')
  const folder = await mkdtemp(join(root, '.wrangler', 'secrets-'))
  try {
    const secrets = join(folder, 'bindings.json')
    await writeFile(secrets, JSON.stringify({WRITE_TOKEN: writeToken, OWNER_TOKEN: ownerToken}), {mode: 0o600, flag: 'wx'})
    wrangler(['deploy', '--secrets-file', secrets])
  } finally {
    await rm(folder, {recursive: true, force: true})
  }
  await replacePrivate(configFile, JSON.stringify({...configured, mode: 'cloudflare'}, null, 2) + '\n')
  console.log(`MCP URL: ${origin}/mcp
In ChatGPT on the web, open Plugins (or Apps), add a custom MCP server and select OAuth.
Use dynamic client registration. If ChatGPT shows a callback, copy that exact URL into CHATGPT_REDIRECT_URI and rerun this command.
Connect and enter owner_token from your private forever.config.json only on your Worker’s consent page.
Start the companion with python3 companion.py or install autostart using launch_agent.py.`)
}

try {
  await mkdir(join(root, '.wrangler'), {recursive: true})
  await deploy()
} catch (error) {
  // Never forward Wrangler logs, TOML parse errors, or secret-bearing command output.
  console.error(error.constructor === Error && /^(Wrangler|Set |Keep |Use |Sign |OAUTH_ORIGIN|The private config)/.test(error.message)
    ? error.message : 'Deployment setup failed. Check your private config files and Wrangler installation.')
  process.exitCode = 1
}
