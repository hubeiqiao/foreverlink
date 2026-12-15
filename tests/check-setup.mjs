import assert from 'node:assert/strict'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {homedir, tmpdir} from 'node:os'
import {dirname, join, win32} from 'node:path'
import {Readable, Writable} from 'node:stream'
import {test} from 'node:test'
import {fileURLToPath} from 'node:url'
import {createConfig, discoverGame, findPython, planClaudeConfig, setup} from '../server/setup.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const claudeName = 'claude_desktop_config.json'

function fixture(t, {normalizeCase = false} = {}) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'ForeverLink Setup '))
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}))
  const repo = join(dir, 'ForeverLink')
  const source = join(repo, 'addon/ForeverLink')
  const home = join(dir, 'Home')
  const wow = join(dir, 'World of Warcraft')
  const game = join(wow, '_forever_')
  const addons = join(game, 'Interface/AddOns')
  const destination = join(addons, 'ForeverLink')
  const npm = join(dir, 'npm-cli.js')
  fs.mkdirSync(addons, {recursive: true})
  fs.cpSync(join(root, 'addon/ForeverLink'), source, {recursive: true})
  fs.mkdirSync(join(repo, 'examples'))
  fs.copyFileSync(join(root, 'examples', 'forever.config.example.json'), join(repo, 'examples', 'forever.config.example.json'))
  fs.writeFileSync(join(repo, 'package.json'), JSON.stringify({
    dependencies: {example: '1.0.0'},
    devDependencies: {'deploy-example': '1.0.0'},
  }))
  fs.writeFileSync(npm, '')
  const env = {FOREVER_WOW_DIR: wow, APPDATA: join(home, 'AppData/Roaming'), npm_execpath: npm}
  const platform = process.platform === 'win32' ? 'win32' : 'darwin'
  const claude = platform === 'win32' ? join(env.APPDATA, 'Claude', claudeName)
    : join(home, 'Library/Application Support/Claude', claudeName)
  const calls = []
  const output = []
  const health = {}
  return {dir, repo, source, home, wow, game, addons, destination, claude, calls, output, health,
    invoke: async (answers, options = {}) => {
      calls.length = 0
      output.length = 0
      await setup({repo, env, home, platform,
        input: Readable.from([answers]),
        output: new Writable({write(chunk, encoding, callback) { output.push(String(chunk)); callback() }}),
        run(command, args, settings) {
          calls.push({command, args, settings})
          if (args.includes('--check-game-folders') || args.includes('--install-linked-addon')) {
            const check = spawnSync(process.platform === 'win32' ? 'python' : 'python3',
              [join(root, 'installer/foreverlink_setup.py'), ...args.slice(1)], {encoding: 'utf8'})
            // Windows can expand short names or change casing between realpathSync and Path.resolve.
            if (normalizeCase && args.includes('--check-game-folders')) {
              check.stdout = check.stdout.replace('World of Warcraft', 'WORLD OF WARCRAFT')
            }
            return check
          }
          if (args.includes('-c')) return {status: 0, stdout: JSON.stringify(join(dir, 'Python/python'))}
          if (args.includes('health')) return {status: health.cloudUpload ? 1 : 0, stdout: JSON.stringify({
            snapshot: true, companionHeartbeat: true, capture: 'saved-variables', unrelated: 'fixture-diagnostic', ...health,
          }), stderr: 'fixture-diagnostic'}
          if (args.includes('deploy')) return {status: 0, stdout: 'MCP URL: https://fixture.workers.dev/mcp\nfixture-diagnostic'}
          return {status: 0, stdout: 'fixture-diagnostic'}
        },
        ...options,
      })
      return output.join('')
    },
  }
}

function write(path, contents) {
  fs.mkdirSync(dirname(path), {recursive: true})
  fs.writeFileSync(path, contents)
}

test('Windows game discovery prefers explicit paths and deduplicates registry and standard installs', () => {
  const standard = 'C:\\Program Files (x86)\\World of Warcraft\\_forever_'
  const custom = 'D:\\Games\\World of Warcraft\\_forever_'
  const adjacent = 'E:\\Blizzard\\World of Warcraft\\_forever_'
  const markers = [win32.join(standard, 'WowClassic.exe'), win32.join(custom, 'Interface/AddOns'),
    win32.join(adjacent, 'WTF/Account')].map(path => path.toLowerCase())
  const files = {
    statSync(path) {
      if (markers.includes(path.toLowerCase())) return {}
      throw Object.assign(new Error(), {code: 'ENOENT'})
    },
    realpathSync(path) { return [standard, custom, adjacent].find(dir => dir.toLowerCase() === path.toLowerCase()) },
  }
  const run = (command, args) => {
    assert.equal(command, 'reg.exe')
    if (args[1] === 'HKLM\\SOFTWARE\\Blizzard Entertainment\\World of Warcraft' && args.includes('/reg:32')) {
      return {status: 0, stdout: '    InstallPath    REG_SZ    D:\\Games\\World of Warcraft\\_retail_\\Wow.exe\r\n'}
    }
    if (args[1] === 'HKCU\\SOFTWARE\\Blizzard Entertainment\\Battle.net') {
      return {status: 0, stdout: '    InstallPath    REG_EXPAND_SZ    %LAUNCHER_DIR%\\Battle.net.exe\r\n'}
    }
    return {status: 1}
  }
  const defaults = {platform: 'win32', files, home: homedir()}
  assert.deepEqual(discoverGame({...defaults, env: {LAUNCHER_DIR: 'E:\\Blizzard\\Battle.net'}, run}),
    [standard, custom, adjacent])
  assert.deepEqual(discoverGame({...defaults, env: {FOREVER_WOW_DIR: '"D:/Games/World of Warcraft"'}, run: assert.fail}), [custom])
  assert.deepEqual(discoverGame({...defaults, env: {FOREVER_WOW_DIR: 'Z:/Missing'}, run: assert.fail}), [])
})

test('macOS game discovery checks Applications and reports competing installs', () => {
  const games = ['/Applications/World of Warcraft/_forever_', '/home/fixture/Applications/World of Warcraft/_forever_']
  const files = {
    statSync(path) {
      if (games.some(game => path === game + '/Interface/AddOns')) return {}
      throw Object.assign(new Error(), {code: 'ENOENT'})
    },
    realpathSync: path => path,
  }
  assert.deepEqual(discoverGame({platform: 'darwin', env: {}, home: '/home/fixture', files}), games)
})

test('Windows Python fallback accepts Unicode paths and disables automatic installs', () => {
  const python = 'C:\\Users\\Élodie\\Python\\python.exe'
  assert.equal(findPython({platform: 'win32', env: {}, run(command, args, options) {
    assert.equal(options.env.PYTHON_MANAGER_AUTOMATIC_INSTALL, 'false')
    assert.ok(args.includes('-B'))
    if (command === 'py') {
      assert.equal(args[0], '-3')
      return {status: 1}
    }
    return {status: 0, stdout: JSON.stringify(python)}
  }}), python)
})

test('setup explains a Cloud rejection even with a recent local capture', async t => {
  const f = fixture(t)
  f.health.capture = 'live-log'
  f.health.cloudUpload = {status: 429, error: 'daily_request_quota', rejected: 'private-digest'}
  const output = await f.invoke('', {yes: true})
  assert.match(output, /Health check — needs attention.*Cloud upload failed.*HTTP 429 daily_request_quota/)
  assert.doesNotMatch(output, /private-digest/)
})

test('setup installs the bundled addon and keeps other addons and a differing copy', async t => {
  const f = fixture(t)
  const neighbor = join(f.addons, 'OtherAddon', 'untouched.lua')
  write(neighbor, 'other addon contents')
  const first = await f.invoke('', {yes: true})
  const toc = join(f.destination, 'ForeverLink.toc')
  assert.deepEqual(fs.readFileSync(toc), fs.readFileSync(join(f.source, 'ForeverLink.toc')))
  assert.match(first, /Health check — passed.*saved game data/)
  assert.doesNotMatch(first, /fixture-diagnostic/)
  write(toc, 'local addon edits')
  const skipped = await f.invoke('', {yes: true})
  assert.match(skipped, /existing copy kept/)
  assert.equal(fs.readFileSync(toc, 'utf8'), 'local addon edits')
  const replaced = await f.invoke('y\n3\nn\n')
  assert.match(replaced, /Replace the existing ForeverLink addon folder/)
  assert.deepEqual(fs.readFileSync(toc), fs.readFileSync(join(f.source, 'ForeverLink.toc')))
  assert.equal(fs.readFileSync(neighbor, 'utf8'), 'other addon contents')
  assert.deepEqual(fs.readdirSync(f.addons).sort(), ['ForeverLink', 'OtherAddon'])
})

test('an ordinary AddOns folder keeps the original installer across Windows path spellings', async t => {
  const f = fixture(t, {normalizeCase: true})
  await f.invoke('', {yes: true})
  assert.ok(!f.calls.some(({args}) => args.includes('--install-linked-addon')))
  assert.ok(fs.existsSync(join(f.destination, 'ForeverLink.toc')))
})

test('source setup validates and installs through a sync folder and refuses a dangling link', async t => {
  const f = fixture(t)
  const sync = join(f.dir, 'Synced AddOns')
  fs.renameSync(f.addons, sync)
  fs.symlinkSync(sync, f.addons, 'junction')
  await f.invoke('', {yes: true, dryRun: true})
  assert.deepEqual(fs.readdirSync(sync), [])
  await f.invoke('', {yes: true})
  assert.deepEqual(fs.readdirSync(sync), ['ForeverLink'])
  assert.ok(fs.existsSync(join(sync, 'ForeverLink/ForeverLink.toc')))
  assert.ok(f.calls.some(({args}) => args.includes('--install-linked-addon')))
  fs.renameSync(sync, sync + ' offline')
  await assert.rejects(f.invoke('', {yes: true}), /AddOns.*missing.*local folder/)
})

test('new settings retain automatic discovery and existing settings are opaque', t => {
  const f = fixture(t)
  const file = join(f.repo, 'settings.fixture')
  const example = join(f.repo, 'examples', 'forever.config.example.json')
  const args = {game: f.game, python: 'fixture-python', executable: 'fixture-node'}
  assert.equal(createConfig(file, example, args), true)
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(config.wow_dir, f.game)
  assert.equal(config.python, args.python)
  assert.equal(config.news_node, args.executable)
  assert.equal(config.account, null)
  assert.deepEqual(config.character, {name: null, realm: null})
  write(file, Buffer.from([0x01, 0x02, 0x03]))
  assert.equal(createConfig(file, join(f.repo, 'missing-example'), args), false)
  assert.deepEqual(fs.readFileSync(file), Buffer.from([0x01, 0x02, 0x03]))
})

test('Claude merge previews only ForeverLink and backs up exact prior bytes', async t => {
  const f = fixture(t)
  const config = {theme: 'dark', mcpServers: {
    another: {command: 'other', env: {API_KEY: 'private-fixture-value'}},
    forever: {command: 'old', env: {API_KEY: 'old-fixture-value'}},
  }}
  const raw = '\uFEFF' + JSON.stringify(config)
  write(f.claude, raw)
  const declined = await f.invoke('1\nn\nn\n')
  assert.match(declined, /@@ mcpServers @@/)
  assert.doesNotMatch(declined, /private-fixture-value|old-fixture-value|API_KEY/)
  assert.equal(fs.readFileSync(f.claude, 'utf8'), raw)
  const approved = await f.invoke('1\ny\nn\n')
  assert.match(approved, /Claude Desktop — configured/)
  const after = JSON.parse(fs.readFileSync(f.claude, 'utf8'))
  assert.equal(after.theme, config.theme)
  assert.deepEqual(after.mcpServers.another, config.mcpServers.another)
  assert.deepEqual(after.mcpServers.forever.args, [join(f.repo, 'server', 'local-mcp.mjs')])
  const backupName = fs.readdirSync(dirname(f.claude)).find(name => name.startsWith(claudeName + '.bak-'))
  assert.equal(fs.readFileSync(join(dirname(f.claude), backupName), 'utf8'), raw)
  assert.equal(planClaudeConfig(f.claude, after.mcpServers.forever), null)
  const plan = planClaudeConfig(f.claude, {command: 'new'})
  write(f.claude, '{}')
  assert.throws(() => plan.apply(), /changed after the preview/)
  assert.equal(fs.readFileSync(f.claude, 'utf8'), '{}')
})

test('dry run plans local changes and never invokes a mutating command', async t => {
  const f = fixture(t)
  write(f.claude, '{}')
  const before = fs.readdirSync(f.dir, {recursive: true}).sort()
  const preview = await f.invoke('1\ny\ny\n', {dryRun: true})
  assert.match(preview, /Would install npm dependencies: npm ci --omit=dev/)
  assert.match(preview, /Would copy:/)
  assert.match(preview, /Would create forever.config.json/)
  assert.match(preview, /Would write the Claude Desktop config/)
  assert.match(preview, /Would run companion\/launch_agent\.py --install --local/)
  assert.match(preview, /Would run companion\/companion\.py --local --once/)
  assert.match(preview, /Would run npm run health/)
  assert.deepEqual(fs.readdirSync(f.dir, {recursive: true}).sort(), before)
  assert.equal(fs.readFileSync(f.claude, 'utf8'), '{}')
  assert.ok(f.calls.every(({args}) => args.includes('-c') || args.includes('--check-game-folders')))
})

test('Cloudflare install, deployment, and upload require explicit approvals', async t => {
  const f = fixture(t)
  const declined = await f.invoke('2\nn\ny\n')
  assert.match(declined, /deployment skipped/)
  assert.ok(!f.calls.some(({args}) => args.includes('deploy') || args.includes('--include=dev')))
  assert.deepEqual(f.calls.find(({args}) => args.includes('--install'))?.args,
    [join(f.repo, 'companion', 'launch_agent.py'), '--install', '--local'])

  const deployed = await f.invoke('2\ny\nn\n')
  assert.match(deployed, /MCP URL: https:\/\/fixture.workers.dev\/mcp/)
  assert.doesNotMatch(deployed, /fixture-diagnostic/)
  assert.ok(f.calls.some(({args}) => args.includes('--include=dev')))
  assert.deepEqual(f.calls.find(({args}) => args.includes('--once'))?.args,
    [join(f.repo, 'companion', 'companion.py'), '--local', '--once'])
  assert.ok(!f.calls.some(({args}) => args.includes('--install')))

  const before = fs.readdirSync(f.dir, {recursive: true}).sort()
  const cloudPreview = await f.invoke('2\ny\ny\n', {dryRun: true})
  assert.match(cloudPreview, /Would run npm run deploy/)
  assert.match(cloudPreview, /Would run companion\/launch_agent\.py --install\./)
  assert.deepEqual(fs.readdirSync(f.dir, {recursive: true}).sort(), before)
  assert.ok(f.calls.every(({args}) => args.includes('-c') || args.includes('--check-game-folders')))

  await f.invoke('2\ny\ny\n')
  assert.ok(f.calls.some(({args}) => args.includes('--install') && !args.includes('--local')))
})

test('Cloud setup prepares and opens the local guide without enrolling or uploading', async t => {
  const f = fixture(t)
  const output = await f.invoke('4\n')
  assert.match(output, /ForeverLink Cloud \(easiest\)/)
  assert.match(output, /click Connect\.[\s\S]+Approve on this computer[\s\S]+click Allow and connect\. You return to your AI app automatically\./)
  assert.doesNotMatch(output, /Connect on the consent page/)
  assert.match(output, /copy the pairing code and paste it on the consent page/)
  assert.match(output, /ForeverLink Pairing — opened for pairing-code fallback/)
  const selected = f.calls.findIndex(({args}) => args.includes('--prepare-cloud-config'))
  const installed = f.calls.findIndex(({args}) => args.includes('--install'))
  const opened = f.calls.findIndex(({args}) => args.includes('--pair-page') && args.includes('--open-only'))
  assert.ok(selected >= 0 && selected < installed && installed < opened)
  assert.ok(f.calls.some(({args}) => args.includes('--pairing-shortcut')))
  assert.ok(f.calls.every(({args}) => !args.includes('--register-cloud') && !args.includes('--once') &&
    !args.includes('--link-browser') && !args.includes('deploy')))
})

test('Cloud preview does not register or install uploading autostart', async t => {
  const f = fixture(t)
  const output = await f.invoke('4\n', {dryRun: true})
  assert.match(output, /Would open the local ForeverLink Pairing page/)
  assert.match(output, /Would run companion\/launch_agent\.py --install\./)
  assert.doesNotMatch(output, /Pairing code:/)
  assert.ok(f.calls.every(({args}) => !args.includes('--register-cloud') && !args.includes('--install') &&
    !args.includes('--link-browser') && !args.includes('--pairing-shortcut')))
})

test('Windows launcher uses CRLF exclusively', () => {
  const launcher = fs.readFileSync(join(root, 'Setup-ForeverLink.cmd'), 'ascii')
  assert.ok(launcher.endsWith('\r\n'))
  assert.doesNotMatch(launcher.replaceAll('\r\n', ''), /[\r\n]/)
})
