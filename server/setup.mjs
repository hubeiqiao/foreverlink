import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import {homedir} from 'node:os'
import {basename, dirname, join, resolve, posix, win32} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const addonName = 'ForeverLink'
const configName = 'forever.config.json'
const claudeName = 'claude_desktop_config.json'
const nodeDownload = 'https://nodejs.org/en/download/'
const pythonDownload = 'https://www.python.org/downloads/windows/'
const pairPage = 'http://127.0.0.1:47615/'

class SetupError extends Error {}

function stat(files, path, follow = true) {
  try {
    return follow ? files.statSync(path) : files.lstatSync(path)
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error
    return null
  }
}

function gameFolder(candidate, path, files, home) {
  const folder = path.resolve(candidate.trim().replace(/^"|"$/g, '').replace(/^~(?=[/\\])/, () => home))
  const parent = path.basename(folder).toLowerCase() === '_forever_' ? path.dirname(folder) : folder
  const game = path.join(parent, '_forever_')
  const installMarkers = ['Interface/AddOns', 'WTF/Account', 'Wow.exe', 'WowClassic.exe', 'WowForever.exe']
  // Let the folder check explain broken links, even when the only installation marker is offline.
  const linked = files.lstatSync && ['Interface', 'Interface/AddOns', 'WTF', 'WTF/Account']
    .some(marker => stat(files, path.join(game, marker), false)?.isSymbolicLink())
  if (linked || installMarkers.some(marker => stat(files, path.join(game, marker)))) return files.realpathSync(game)
  return null
}

function windowsRoots(env, run) {
  const folders = [env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', env.ProgramFiles || 'C:\\Program Files']
  const systemDrive = env.SystemDrive || 'C:'
  const roots = [...folders.map(folder => win32.join(folder, 'World of Warcraft')), win32.join(systemDrive + '\\', 'Games', 'World of Warcraft')]
  const registry = [
    ['Blizzard Entertainment\\World of Warcraft', 'InstallPath'],
    ['Blizzard Entertainment\\World of Warcraft Classic', 'InstallPath'],
    ['Blizzard Entertainment\\World of Warcraft Forever', 'InstallPath'],
    ['Blizzard Entertainment\\Battle.net', 'InstallPath'],
    ...['World of Warcraft', 'World of Warcraft Classic', 'Battle.net'].map(name =>
      [`Microsoft\\Windows\\CurrentVersion\\Uninstall\\${name}`, 'InstallLocation']),
  ]
  for (const hive of ['HKLM', 'HKCU']) {
    for (const view of ['64', '32']) {
      for (const [key, value] of registry) {
        const result = run('reg.exe', ['query', `${hive}\\SOFTWARE\\${key}`, '/v', value, `/reg:${view}`],
          {encoding: 'utf8', windowsHide: true, timeout: 2000})
        if (result.status !== 0) continue
        const row = result.stdout.split(/\r?\n/).map(line => line.trim()).find(line => line.startsWith(value + ' '))
        const data = row?.match(/\s+REG_(?:EXPAND_)?SZ\s+(.+)$/)?.[1]
        if (!data) continue
        let install = data.trim().replace(/^"|"$/g, '').replace(/%([^%]+)%/g, (match, name) => env[name] ?? match)
        if (/\.exe$/i.test(install)) install = win32.dirname(install)
        if (!win32.isAbsolute(install)) continue
        if (/battle\.net/i.test(key)) {
          roots.push(win32.join(win32.dirname(install), 'World of Warcraft'))
        } else {
          if (/^_.+_$/.test(win32.basename(install))) install = win32.dirname(install)
          roots.push(install)
        }
      }
    }
  }
  return roots
}

export function discoverGame({platform = process.platform, env = process.env, home = homedir(), files = fs, run = spawnSync} = {}) {
  const path = platform === 'win32' ? win32 : posix
  const normalize = candidate => gameFolder(candidate, path, files, home)
  if (env.FOREVER_WOW_DIR?.trim()) {
    const game = normalize(env.FOREVER_WOW_DIR)
    return game ? [game] : []
  }

  let roots
  if (platform === 'win32') {
    roots = windowsRoots(env, run)
  } else if (platform === 'darwin') {
    roots = ['/Applications/World of Warcraft', posix.join(home, 'Applications/World of Warcraft')]
  } else {
    roots = ['Games/battlenet/drive_c', '.wine/drive_c']
      .map(prefix => posix.join(home, prefix, 'Program Files (x86)/World of Warcraft'))
  }
  const found = new Map()
  for (const candidate of roots) {
    const game = normalize(candidate)
    if (game) found.set(platform === 'win32' ? game.toLowerCase() : game, game)
  }
  return [...found.values()]
}

export function findPython({platform = process.platform, env = process.env, run = spawnSync} = {}) {
  const candidates = platform === 'win32' ? [
    ['py', '-3'], ['python'],
    ...(env.LOCALAPPDATA ? [[win32.join(env.LOCALAPPDATA, 'Programs/Python/Python313/python.exe')]] : []),
    ...(env.ProgramFiles ? [[win32.join(env.ProgramFiles, 'Python313/python.exe')]] : []),
  ] : [['python3'], ['python']]
  const probe = 'import json, sys; sys.exit(1) if sys.version_info < (3, 10) else print(json.dumps(sys.executable))'
  for (const [command, ...args] of candidates) {
    const result = run(command, [...args, '-I', '-S', '-B', '-c', probe], {encoding: 'utf8', windowsHide: true,
      timeout: 5000, env: {...env, PYTHON_MANAGER_AUTOMATIC_INSTALL: 'false'}})
    if (result.status !== 0) continue
    try {
      const executable = JSON.parse(result.stdout)
      if (typeof executable === 'string' && (platform === 'win32' ? win32 : posix).isAbsolute(executable)) return executable
    } catch {
      // A launcher without an installed interpreter may return its own output.
    }
  }
  return null
}

export function hasDependencies(includeDev = false, repo = root) {
  const project = JSON.parse(fs.readFileSync(join(repo, 'package.json'), 'utf8'))
  const dependencies = includeDev ? {...project.dependencies, ...project.devDependencies} : project.dependencies
  return Object.entries(dependencies).every(([name, version]) => {
    try {
      return JSON.parse(fs.readFileSync(join(repo, 'node_modules', name, 'package.json'), 'utf8')).version === version
    } catch {
      return false
    }
  })
}

function npmRunner(platform, env, executable, run, repo) {
  // On Windows npm.cmd requires a shell. Use the CLI bundled with Node instead.
  const bundled = join(dirname(executable), 'node_modules/npm/bin/npm-cli.js')
  const cli = env.npm_execpath && basename(env.npm_execpath) === 'npm-cli.js' ? env.npm_execpath : bundled
  return (args, options = {}) => {
    const settings = {cwd: repo, env, windowsHide: true, encoding: 'utf8', ...options}
    if (stat(fs, cli)?.isFile()) return run(executable, [cli, ...args], settings)
    if (platform !== 'win32') return run('npm', args, settings)
    return {status: null}
  }
}

function sameAddon(source, destination) {
  const target = stat(fs, destination, false)
  if (!target) return false
  if (stat(fs, source).isFile()) {
    return target.isFile() && fs.readFileSync(source).equals(fs.readFileSync(destination))
  }
  if (!target.isDirectory()) return false
  const bundled = fs.readdirSync(source)
  const installed = fs.readdirSync(destination)
  return bundled.length === installed.length && bundled.every(name =>
    installed.includes(name) && sameAddon(join(source, name), join(destination, name)))
}

export function installAddon(source, destination, replace = false) {
  const parent = dirname(destination)
  fs.mkdirSync(parent, {recursive: true})
  const staging = fs.mkdtempSync(join(parent, '.foreverlink-setup-'))
  const next = join(staging, 'new')
  const previous = join(staging, 'previous')
  let moved = false
  try {
    fs.cpSync(source, next, {recursive: true})
    const installed = stat(fs, destination, false)
    if (installed) {
      if (!replace || !installed.isDirectory()) throw new SetupError('The addon folder changed. Run setup again.')
      fs.renameSync(destination, previous)
      moved = true
    }
    fs.renameSync(next, destination)
    moved = false
  } catch (error) {
    if (moved) {
      try {
        fs.renameSync(previous, destination)
        moved = false
      } catch {
        throw new SetupError(`Could not restore the former addon. It is saved at ${previous}.`)
      }
    }
    throw error
  } finally {
    if (!moved) fs.rmSync(staging, {recursive: true, force: true})
  }
}

export function createConfig(file, example, {game, python, executable}) {
  if (stat(fs, file, false)) return false
  const settings = JSON.parse(fs.readFileSync(example, 'utf8'))
  Object.assign(settings, {wow_dir: game, python, news_node: executable})
  const staging = fs.mkdtempSync(join(dirname(file), '.foreverlink-settings-'))
  try {
    const next = join(staging, configName)
    fs.writeFileSync(next, JSON.stringify(settings, null, 2) + '\n', {mode: 0o600})
    fs.copyFileSync(next, file, fs.constants.COPYFILE_EXCL)
    return true
  } catch (error) {
    if (error.code === 'EEXIST') return false
    throw error
  } finally {
    fs.rmSync(staging, {recursive: true, force: true})
  }
}

function claudeFile(platform, home, env) {
  if (platform === 'win32') return join(env.APPDATA || join(home, 'AppData/Roaming'), 'Claude', claudeName)
  if (platform === 'darwin') return join(home, 'Library/Application Support/Claude', claudeName)
  return null
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function planClaudeConfig(file, entry) {
  function read() {
    const status = stat(fs, file, false)
    if (!status) return null
    if (!status.isFile()) throw new SetupError('Claude Desktop config is not a regular file.')
    return fs.readFileSync(file)
  }
  const before = read()
  let config
  try {
    config = before ? JSON.parse(before.toString('utf8').replace(/^\uFEFF/, '')) : {}
  } catch {
    throw new SetupError('Claude Desktop config contains invalid JSON. Fix it in Claude Desktop and run setup again.')
  }
  if (!object(config) || (Object.hasOwn(config, 'mcpServers') && !object(config.mcpServers))) {
    throw new SetupError('Claude Desktop config has an invalid mcpServers section.')
  }
  const servers = config.mcpServers ?? {}
  const previous = servers.forever
  if (JSON.stringify(previous) === JSON.stringify(entry)) return null
  const replacement = JSON.stringify({...config, mcpServers: {...servers, forever: entry}}, null, 2) + '\n'
  const diff = [
    '@@ mcpServers @@',
    ...(Object.hasOwn(servers, 'forever') ? ['- "forever": [existing entry hidden]'] : []),
    ...`"forever": ${JSON.stringify(entry, null, 2)}`.split('\n').map(line => '+ ' + line),
  ].join('\n')

  return {diff, apply() {
    const parent = dirname(file)
    fs.mkdirSync(parent, {recursive: true})
    const staging = fs.mkdtempSync(join(parent, '.foreverlink-config-'))
    const next = join(staging, claudeName)
    const backup = before ? file + '.bak-' + basename(staging).slice('.foreverlink-config-'.length) : null
    try {
      fs.writeFileSync(next, replacement, {mode: 0o600})
      const current = read()
      if (before ? !current?.equals(before) : current) {
        throw new SetupError('Claude Desktop config changed after the preview. Run setup again.')
      }
      if (backup) {
        fs.writeFileSync(backup, before, {mode: 0o600, flag: 'wx'})
        fs.renameSync(next, file)
      } else {
        fs.copyFileSync(next, file, fs.constants.COPYFILE_EXCL)
      }
      return backup
    } finally {
      fs.rmSync(staging, {recursive: true, force: true})
    }
  }}
}

function healthCapture(result) {
  for (const line of (result.stdout ?? '').split(/\r?\n/)) {
    if (!line.startsWith('{')) continue
    try {
      const health = JSON.parse(line)
      const snapshot = health.snapshot === true ? 'ready' : 'missing'
      const heartbeat = health.companionHeartbeat === true ? 'recent' : 'missing or stale'
      const capture = {stale: 'stale', 'live-log': 'live log', 'saved-variables': 'saved game data', missing: 'missing'}
      const failure = health.cloudUpload
      const status = Number.isInteger(failure?.status) ? `HTTP ${failure.status} ` : ''
      const error = /^[a-zA-Z_]{1,40}$/.test(failure?.error ?? '') ? failure.error : 'upload_failed'
      const cloud = failure ? ` Cloud upload failed (${status}${error}).` : ''
      return `Snapshot ${snapshot}. Companion heartbeat ${heartbeat}. Capture ${Object.hasOwn(capture, health.capture) ? capture[health.capture] : 'unknown'}.${cloud}`
    } catch {
      // npm also writes a command banner. Only its health JSON is relevant.
    }
  }
  return ''
}

export async function setup({yes = false, dryRun = false, repo = root, env = process.env, home = homedir(),
  platform = process.platform, executable = process.execPath, run = spawnSync,
  input = process.stdin, output = process.stdout} = {}) {
  const print = line => output.write(line + '\n')
  const readline = yes ? null : createInterface({input, terminal: false})
  const lines = readline?.[Symbol.asyncIterator]()
  async function ask(question) {
    if (!lines) return ''
    output.write(question + ' ')
    const answer = await lines.next()
    return answer.done ? null : answer.value.trim()
  }
  const confirm = async question => /^y(?:es)?$/i.test(await ask(question + ' [y/N]') ?? '')
  const note = (label, status) => checklist.push(`- ${label} — ${status}`)
  const checklist = []
  const path = platform === 'win32' ? win32 : posix

  try {
    print(`ForeverLink setup${dryRun ? ' (dry run)' : ''}`)
    const python = findPython({platform, env, run})
    if (!python) throw new SetupError(platform === 'win32'
      ? `Python 3.10 or newer is required. Run Setup-ForeverLink.cmd or download it from ${pythonDownload}`
      : 'Install Python 3.10 or newer from https://www.python.org/downloads/, then run setup again.')
    note('Node.js and Python', 'ready')

    const found = discoverGame({platform, env, home, run})
    let [game] = found.length === 1 ? found : []
    const childEnv = {...env, PYTHONDONTWRITEBYTECODE: '1'}
    if (!game) {
      if (env.FOREVER_WOW_DIR?.trim()) {
        print('FOREVER_WOW_DIR points to a folder that setup could not use. Update or remove that setting before starting your client.')
        delete childEnv.FOREVER_WOW_DIR
      }
      print(found.length ? 'Found more than one WoW Forever installation.' : 'Could not find the WoW Forever installation.')
      found.forEach((folder, index) => print(`  ${index + 1}. ${folder}`))
      while (!game) {
        const answer = await ask('Paste the World of Warcraft or _forever_ folder, or choose its number. (Enter to stop)')
        if (!answer) throw new SetupError('Setup stopped. Set FOREVER_WOW_DIR to the game folder and run setup again.')
        game = found[Number(answer) - 1] ?? gameFolder(answer, path, fs, home)
        if (!game) print('That folder does not contain a WoW Forever installation.')
      }
    }
    print(`WoW Forever folder: ${game}`)
    if (childEnv.FOREVER_WOW_DIR) childEnv.FOREVER_WOW_DIR = game
    const npm = npmRunner(platform, childEnv, executable, run, repo)
    const needsInstall = !hasDependencies(false, repo)
    if (needsInstall) {
      print(dryRun ? 'Would install npm dependencies: npm ci --omit=dev' : 'Installing ForeverLink dependencies…')
      if (!dryRun && npm(['ci', '--omit=dev']).status !== 0) {
        throw new SetupError('Could not install dependencies. Check that Node includes npm and you have an internet connection.')
      }
    }
    note('ForeverLink dependencies', dryRun && needsInstall ? 'installation planned' : 'ready')

    const source = join(repo, 'addon', addonName)
    function folderCheck(...args) {
      const check = run(python, [join(repo, 'installer', 'foreverlink_setup.py'), '--game', game, ...args],
        {cwd: repo, env: childEnv, windowsHide: true, encoding: 'utf8', timeout: 120000})
      if (check.status !== 0) throw new SetupError(check.stderr?.trim() || 'Check your WoW folders and rerun setup.')
      return check.stdout
    }
    const {linked, addons} = JSON.parse(folderCheck('--check-game-folders'))
    const destination = linked ? join(addons, addonName) : join(game, 'Interface', 'AddOns', addonName)
    const installed = stat(fs, destination, false)
    if (sameAddon(source, destination)) {
      note('ForeverLink addon', 'already up to date')
    } else if (installed && !installed.isDirectory()) {
      print('The existing ForeverLink addon path is a link or a file. Move it yourself if you want to install the bundled addon.')
      note('ForeverLink addon', 'existing path kept')
    } else {
      print(`${dryRun ? 'Would copy' : 'Addon destination'}: ${destination}`)
      if (installed) print('The installed ForeverLink addon differs from the bundled copy.')
      const replace = installed && await confirm('Replace the existing ForeverLink addon folder?')
      if (installed && !replace) {
        note('ForeverLink addon', 'existing copy kept')
      } else {
        if (!dryRun) {
          if (linked) folderCheck('--install-linked-addon', addons, ...(replace ? ['--replace-addon'] : []))
          else installAddon(source, destination, Boolean(replace))
        }
        note('ForeverLink addon', dryRun ? 'copy planned' : 'installed')
      }
    }

    const config = join(repo, configName)
    if (stat(fs, config, false)) {
      print('Existing ForeverLink settings kept. Your saved settings still control which install and character the companion uses.')
      note('ForeverLink settings', 'existing file kept by setup')
    } else if (dryRun) {
      print(`Would create ${configName} with automatic account and character discovery.`)
      note('ForeverLink settings', 'creation planned')
    } else {
      const created = createConfig(config, join(repo, 'examples', 'forever.config.example.json'), {game, python, executable})
      note('ForeverLink settings', created ? 'created with automatic character discovery' : 'existing file kept by setup')
    }

    const claude = claudeFile(platform, home, env)
    let mode = '3'
    if (!yes) {
      print('How would you like to connect?')
      print(claude ? '  1. Claude Desktop on this computer' : '  1. Claude Desktop (Windows and macOS only)')
      print('  2. ChatGPT through your own Cloudflare account')
      print('  3. Show settings for another client')
      print('  4. ForeverLink Cloud (easiest)')
      const fallback = claude ? '1' : '3'
      do {
        const answer = await ask(`Choose 1, 2, 3, or 4 (Enter for ${fallback}).`)
        mode = answer === null ? '3' : answer || fallback
      } while (!['2', '3', '4', ...(claude ? ['1'] : [])].includes(mode))
    }
    const entry = {command: executable, args: [join(repo, 'server', 'local-mcp.mjs')], env: {FOREVER_PYTHON: python}}
    let deployed = false
    let deployApproved = false
    const cloud = mode === '4'
    const connector = 'https://mcp.wowforeverlink.com/mcp'
    const pythonOptions = {cwd: repo, env: childEnv, windowsHide: true, encoding: 'utf8', timeout: 120000}
    if (mode === '1') {
      try {
        const plan = planClaudeConfig(claude, entry)
        if (!plan) {
          note('Claude Desktop', 'already configured')
        } else {
          print(`Proposed change to ${claude}:`)
          print(plan.diff)
          if (await confirm('Save the change and back up any existing Claude Desktop config?')) {
            if (dryRun) print('Would write the Claude Desktop config and back up the existing file, if present.')
            else {
              const backup = plan.apply()
              if (backup) print(`Claude Desktop backup: ${backup}`)
            }
            note('Claude Desktop', dryRun ? 'change planned' : 'configured')
          } else {
            note('Claude Desktop', 'change skipped')
          }
        }
      } catch (error) {
        print(error instanceof SetupError ? error.message : 'Could not save the Claude Desktop settings.')
        note('Claude Desktop', 'configuration needs attention')
      }
    } else if (mode === '2') {
      print('ChatGPT setup needs a free Cloudflare account. Enable a workers.dev subdomain under Workers & Pages.')
      print('Deployment publishes a Worker in your account, sets up its storage and updates your private ForeverLink settings.')
      print('If Cloudflare opens a browser to sign in, finish signing in there.')
      deployApproved = await confirm('Publish your Worker now using npm run deploy?')
      if (deployApproved) {
        if (dryRun) {
          if (!hasDependencies(true, repo)) print('Would install deployment dependencies: npm ci --include=dev')
          print('Would run npm run deploy.')
          note('Cloudflare Worker', 'deployment planned')
        } else {
          const dependencies = hasDependencies(true, repo) || npm(['ci', '--include=dev']).status === 0
          const result = dependencies ? npm(['run', 'deploy', '--', '--self-host'], {stdio: ['inherit', 'pipe', 'pipe']}) : null
          const mcpUrl = result?.stdout?.match(/^MCP URL: (https:\/\/[a-z0-9.-]+\/mcp)\r?$/m)?.[1]
          deployed = result?.status === 0
          if (deployed) {
            if (mcpUrl) print(`MCP URL: ${mcpUrl}`)
            print('In ChatGPT on the web, add the MCP URL as a custom app with OAuth and dynamic client registration.')
            print('Use the owner credential from your private forever.config.json only on your Worker’s consent page.')
            print('See docs/CHATGPT.md if ChatGPT shows a different callback URL.')
          } else if (result?.stderr?.includes('choose a Cloudflare account.')) {
            print('Cloudflare found multiple accounts. Set CLOUDFLARE_ACCOUNT_ID to the account you want and run setup again.')
          } else {
            print(dependencies
              ? 'Deployment failed. Check Cloudflare sign-in, the workers.dev subdomain and account selection, then run setup again.'
              : 'Could not install the Cloudflare deployment dependencies. Check your internet connection and run setup again.')
          }
          note('Cloudflare Worker', deployed ? 'deployed' : 'deployment failed')
        }
      } else {
        note('Cloudflare Worker', 'deployment skipped')
      }
    } else if (cloud) {
      print('The companion starts at sign-in. Start in your AI app and approve on this computer to begin uploads.')
      if (!dryRun) {
        const prepared = run(python, [join(repo, 'installer', 'foreverlink_setup.py'), '--game', game,
          '--prepare-cloud-config', config], pythonOptions)
        if (prepared.status !== 0) throw new SetupError('Could not prepare ForeverLink Pairing. Check the selected game folder and run setup again.')
      }
      note('ForeverLink Cloud', 'ready for you to connect in your AI app')
    } else {
      print('Add the following MCP server entry to your client settings:')
      print(JSON.stringify({mcpServers: {forever: entry}}, null, 2))
      note('MCP client', 'settings ready to copy')
    }

    const uploadPrompt = deployed || (dryRun && deployApproved)
    const installAtLogin = cloud || await confirm(uploadPrompt
      ? 'Start ForeverLink at sign-in and upload your WoW character data to your Worker?'
      : 'Start ForeverLink at sign-in to keep capturing game data on this computer?')
    if (dryRun) {
      if (!cloud) print('Would run companion/companion.py --local --once.')
      if (installAtLogin) print(`Would run companion/launch_agent.py --install${uploadPrompt || cloud ? '' : ' --local'}.`)
      print('Would run npm run health.')
      note('Local capture and health', 'checks planned')
    } else {
      print('Checking character capture and companion health on this computer…')
      if (!cloud) {
        const capture = run(python, [join(repo, 'companion', 'companion.py'), '--local', '--once'], pythonOptions)
        const running = capture.stderr?.includes('Companion is already running for this state directory.')
        note('Local capture', capture.status === 0 ? (running ? 'companion already running' : 'completed') : 'needs attention')
      }
      if (installAtLogin) {
        const flags = deployed || cloud ? ['--install'] : ['--install', '--local']
        const result = run(python, [join(repo, 'companion', 'launch_agent.py'), ...flags], pythonOptions)
        note('Start at sign-in', result.status === 0 ? 'installed' : 'installation failed')
        if (cloud && result.status !== 0) print(`To start the companion now, run ${platform === 'win32' ? 'python' : 'python3'} companion/companion.py.`)
      }
      const health = npm(['run', 'health'], {timeout: 30000})
      const status = healthCapture(health)
      note('Health check', `${health.status === 0 ? 'passed' : 'needs attention'}${status ? '. ' + status : ''}`)
    }
    if (!installAtLogin || dryRun) note('Start at sign-in', installAtLogin ? 'installation planned' : 'skipped')
    if (cloud && dryRun) {
      print('Would open the local ForeverLink Pairing page on older helpers or the home page on this version and add the ForeverLink desktop shortcut.')
    } else if (cloud) {
      const companion = join(repo, 'companion', 'companion.py')
      const shortcut = run(python, [companion, '--pairing-shortcut'], pythonOptions)
      const opened = run(python, [companion, '--pair-page', '--open-only'], pythonOptions)
      note('ForeverLink / older ForeverLink Pairing', opened.status === 0 ? 'opened for pairing-code fallback'
        : shortcut.status === 0 ? 'open ForeverLink (formerly ForeverLink Pairing) on the desktop' : `open ${pairPage} while the companion runs`)
    }
    print('\nSetup checklist')
    checklist.forEach(print)
    print('\nIn WoW Forever:')
    print('1. Restart WoW if it was open during setup, then enable ForeverLink on the character selection screen.')
    print('2. Log in to the character you want to connect and run /reload.')
    print('3. Type /flk to confirm the addon is active. Run /flk sync if the live capture is missing.')
    if (!cloud) print('4. Run setup again to recheck health if the first check needs a character capture.')
    if (mode === '1') print('Restart Claude Desktop after saving its settings.')
    if (cloud) {
      print(`Add ${connector} as a custom connector with OAuth in your AI app and click Connect.`)
      print('On the consent page, choose Approve on this computer. Check your character on the local page,')
      print('then click Allow and connect. You return to your AI app automatically.')
      print('If nothing happens, double-click ForeverLink (formerly ForeverLink Pairing) on the desktop. Click Connect another AI if shown, then Get pairing code. Now copy the pairing code and paste it on the consent page.')
    }
    if (deployed && !installAtLogin) {
      print(`When ready to start uploading, run ${platform === 'win32' ? 'python' : 'python3'} companion/companion.py from the ForeverLink folder.`)
    }
  } finally {
    readline?.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [major, minor] = process.versions.node.split('.').map(Number)
    if (major < 22 || (major === 22 && minor < 12)) {
      throw new SetupError(`Node.js 22.12 or newer is required. Download it from ${nodeDownload}`)
    }
    let options
    try {
      options = parseArgs({options: {yes: {type: 'boolean'}, 'dry-run': {type: 'boolean'}}}).values
    } catch {
      throw new SetupError('Usage: node server/setup.mjs [--yes] [--dry-run]')
    }
    await setup({yes: options.yes, dryRun: options['dry-run']})
  } catch (error) {
    console.error(error instanceof SetupError ? error.message : 'Setup could not finish. Check folder permissions and run setup again.')
    process.exitCode = 1
  }
}
