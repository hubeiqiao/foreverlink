import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {test} from 'node:test'
import {fileURLToPath} from 'node:url'
import {fetchHelper, INPUTS, planHelper} from '../tools/helper-release.mjs'
import {mobFights} from '../server/mob-fights.mjs'
import {newerAddon} from '../server/player-steps.mjs'

// An addon-only release must carry the exact published helper, so that players and antivirus see no new file.
const root = fileURLToPath(new URL('..', import.meta.url))
const repository = t => {
  const cwd = mkdtempSync(join(tmpdir(), 'helper-release-'))
  t.after(() => rmSync(cwd, {recursive: true, force: true}))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.com', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], {cwd, stdio: 'pipe'})
  git('init', '-q')
  let count = 0
  const commit = (files, tag) => {
    for (const [name, text] of Object.entries({'addon/ForeverLink/ForeverLink.toc': `build ${++count}`, ...files})) {
      mkdirSync(dirname(join(cwd, name)), {recursive: true})
      writeFileSync(join(cwd, name), text)
    }
    git('add', '-A')
    git('commit', '-qm', 'fixture')
    if (tag) git('tag', tag)
  }
  const helper = version => ({'data/data-catalog.json': '{"groups":[],"addons":[]}', 'data/helper-release.json': JSON.stringify({version})})
  return {cwd, git, commit, helper, plan: (published, tag) => planHelper({cwd, published, tag})}
}

test('addon-only releases keep one helper, and a changed helper gets a new version', t => {
  const {commit, helper, plan} = repository(t)
  commit({...helper('0.4.79'), 'companion/live.py': 'a', 'installer/setup.py': 'a'}, 'v0.4.79')
  assert.deepEqual(plan([], 'v0.4.79'), {reuse: false, tag: 'v0.4.79', version: '0.4.79'})
  commit({}, 'v0.4.80')
  assert.deepEqual(plan(['v0.4.79'], 'v0.4.80'), {reuse: true, tag: 'v0.4.79', version: '0.4.79'})
  // The next one still takes the original file, not the copy in v0.4.80.
  commit({'server/x.mjs': 'x', 'tests/test_x.py': 'x'}, 'v0.4.81')
  assert.deepEqual(plan(['v0.4.80', 'v0.4.79'], 'v0.4.81'), {reuse: true, tag: 'v0.4.79', version: '0.4.79'})
  assert.equal(plan(['v0.4.80', 'v0.4.79']).reuse, true)
  commit({'companion/live.py': 'b'})
  assert.equal(plan(['v0.4.81', 'v0.4.79']).reuse, false)  // A branch builds and tests it before anyone picks a version.
  assert.throws(() => plan(['v0.4.81', 'v0.4.79'], 'v0.4.82'), /Set data\/helper-release\.json to 0\.4\.82/)
  commit(helper('0.4.82'), 'v0.4.82')
  assert.deepEqual(plan(['v0.4.81', 'v0.4.79'], 'v0.4.82'), {reuse: false, tag: 'v0.4.82', version: '0.4.82'})
})

test('every input of the program counts', t => {
  const {commit, helper, plan, git} = repository(t)
  commit({...helper('0.4.79'), ...Object.fromEntries(INPUTS.map(name => [name.endsWith('/') ? name + 'file' : name, 'a']))}, 'v0.4.79')
  for (const name of INPUTS) {
    commit({[name.endsWith('/') ? name + 'file' : name]: 'b'})
    assert.equal(plan(['v0.4.79']).reuse, false, name)
    git('reset', '-q', '--hard', 'v0.4.79')
  }
  for (const name of INPUTS) {
    if (name !== 'data/data-catalog.json') assert.ok(existsSync(join(root, name)), name)
  }
})

test('all desktop builds bundle the icons and an icon change invalidates helper reuse', t => {
  const spec = readFileSync(join(root, 'installer/ForeverLink.spec'), 'utf8')
  assert.match(spec, /\(str\(companion \/ 'icons'\), 'companion\/icons'\)/)
  const {commit, helper, plan} = repository(t)
  commit(helper('0.4.79'), 'v0.4.79')
  commit({'companion/icons/gear.webp': 'fixture'})
  assert.equal(plan(['v0.4.79']).reuse, false)
})

test('the packaged files are all covered by the inputs', () => {
  const spec = readFileSync(join(root, 'installer/ForeverLink.spec'), 'utf8')
  for (const [, folder, name] of spec.matchAll(/root \/ '(\w+)' \/ '([\w.]+)'/g)) {
    const path = `${folder}/${name}`
    // The addon is left out on purpose: setup never puts it over a newer one. The version follows the helper.
    if (['addon/ForeverLink', 'data/helper-release.json'].includes(path)) continue
    assert.ok(INPUTS.some(input => path === input || input.endsWith('/') && path.startsWith(input)), path)
  }
})

test('a new helper version without a new helper is refused', t => {
  const {commit, helper, plan} = repository(t)
  commit({...helper('0.4.79'), 'companion/live.py': 'a'}, 'v0.4.79')
  commit(helper('0.4.80'), 'v0.4.80')
  assert.throws(() => plan(['v0.4.79'], 'v0.4.80'), /helper did not change.*0\.4\.79/i)
})

test('a tag without a published helper is not reused, and a release of another branch does not count', t => {
  const {commit, helper, plan, git} = repository(t)
  commit({...helper('0.4.79'), 'companion/live.py': 'a'}, 'v0.4.79')
  git('checkout', '-qb', 'side')
  commit({...helper('0.4.90'), 'companion/live.py': 'side'}, 'v0.4.90')
  git('checkout', '-q', 'v0.4.79')
  commit({}, 'v0.4.80')
  assert.equal(plan(['v0.4.90', 'v0.4.79'], 'v0.4.80').tag, 'v0.4.79')
  assert.throws(() => plan([], 'v0.4.80'), /Set data\/helper-release\.json to 0\.4\.80/)
})

test('a published helper is taken only when every check agrees', t => {
  const {cwd} = repository(t), bytes = Buffer.from('fixture program'), file = 'ForeverLinkSetup.exe'
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const take = ({sums = `${sha256}  ${file}\n`, manifest = {tag: 'v0.4.79', assets: {[file]: {size: bytes.length, sha256}}}, attested = true} = {}) => {
    const calls = [], out = join(cwd, 'dist')
    rmSync(out, {recursive: true, force: true})
    fetchHelper({file, tag: 'v0.4.79', repository: 'fixture/repo', out, gh: args => {
      calls.push(args)
      if (args[0] === 'attestation' && !attested) throw new Error('no attestation')
      if (args[0] === 'release') {
        const dir = args[args.indexOf('--dir') + 1]
        writeFileSync(join(dir, file), bytes)
        writeFileSync(join(dir, 'SHA256SUMS.txt'), sums)
        writeFileSync(join(dir, 'helper-manifest.json'), JSON.stringify(manifest))
      }
    }})
    assert.deepEqual(readFileSync(join(out, file)), bytes)
    return calls
  }
  const attestation = take().find(([command]) => command === 'attestation')
  assert.equal(attestation[attestation.indexOf('--source-ref') + 1], 'refs/tags/v0.4.79')
  assert.equal(attestation[attestation.indexOf('--signer-workflow') + 1], 'fixture/repo/.github/workflows/helper.yml')
  for (const wrong of [{sums: `${'0'.repeat(64)}  ${file}\n`}, {sums: ''}, {attested: false},
    {manifest: {tag: 'v0.4.78', assets: {[file]: {size: bytes.length, sha256}}}},
    {manifest: {tag: 'v0.4.79', assets: {[file]: {size: bytes.length, sha256: '0'.repeat(64)}}}}]) {
    assert.throws(() => take(wrong), undefined, JSON.stringify(wrong))
    assert.equal(existsSync(join(cwd, 'dist', file)), false)
  }
  assert.deepEqual(readdirSync(cwd).filter(name => name.startsWith('published-')), [])
})

test('an addon that came with an older helper is pointed to the addon update', () => {
  const version = JSON.parse(readFileSync(join(root, 'data/helper-release.json'), 'utf8')).version
  const next = version.replace(/\d+$/, patch => Number(patch) + 1)
  assert.match(newerAddon(version, next), new RegExp(next.replaceAll('.', '\\.')))
  assert.match(mobFights({sections: {}}, () => ({}), '0.4.75').reason, /0\.4\.76/)
})

test('the release attests only new files and cannot skip the antivirus scan', () => {
  const workflow = readFileSync(join(root, '.github/workflows/helper.yml'), 'utf8')
  const job = name => workflow.split(new RegExp(`^  ${name}:$`, 'm'))[1].split(/^  [\w-]+:$/m)[0]
  assert.match(job('attach-release'), /needs: \[plan, build, build-macos, build-plugin, package-addon, scan\]/)
  assert.match(job('attach-release'), /if: needs\.plan\.outputs\.reuse != 'true'\n\s+uses: actions\/attest-build-provenance/)
  assert.match(job('scan'), /scan-with-defender\.ps1/)
  assert.doesNotMatch(job('scan'), /continue-on-error|ReportOnly|\n    if:/)
})

test('catalog may be absent in development but is mandatory for a release', t => {
  const {cwd, commit, helper, plan} = repository(t)
  commit({'data/helper-release.json': helper('1.0.0')['data/helper-release.json']})
  assert.equal(plan([]).reuse, false)
  assert.throws(() => plan([], 'v1.0.0'), /data-catalog/)
  commit({'data/data-catalog.json': '{"groups":[],"addons":[]}'})
  assert.equal(plan([], 'v1.0.0').reuse, false)
  assert.ok(INPUTS.includes('data/data-catalog.json'))
  assert.match(readFileSync(join(root, 'installer/ForeverLink.spec'), 'utf8'), /data-catalog\.json/)
})

test('the release accepts only a verified Mac image and the Windows GUI bootloader', () => {
  const read = file => readFileSync(join(root, file), 'utf8')
  const workflow = read('.github/workflows/helper.yml')
  assert.match(read('installer/ForeverLink.spec'), /console=mac/)
  assert.match(read('installer/build-windows.ps1'), /runw/)
  assert.match(workflow, /ForeverLink-macos-unsigned/)
  assert.match(workflow, /verify-macos\.sh/)
  const release = workflow.split('  attach-release:')[1]
  assert.doesNotMatch(release, /macos-unsigned/)
  assert.match(release, /ForeverLink-macos-signed/)
  assert.match(release, /ForeverLink-macos\.dmg/)
  const sign = read('tools/sign-macos.sh')
  for (const check of ['--options runtime', 'notarytool submit', 'stapler staple', 'verify-macos.sh']) assert.ok(sign.includes(check))
})

test('the Windows launcher waits for confirmation and exit before deleting exact files', async () => {
  const {runInNewContext} = await import('node:vm')
  const source = readFileSync(join(root, 'installer/ForeverLink-remove.js'), 'utf8')
  for (const [status, kept] of [[0, 0], [0, 1], [1, 0], [2, 0]]) {
    const removed = [], child = {Status: 0, ExitCode: status}
    const shell = {
      Exec(command) {
        assert.equal(command, '"Fixture Folder/ForeverLink.exe" --remove')
        return child
      },
      RegDelete(key) { removed.push(key) },
    }
    const files = {
      GetParentFolderName: () => 'Fixture Folder', BuildPath: (dir, file) => dir + '/' + file,
      FileExists: path => !removed.includes(path),
      DeleteFile(path) { assert.equal(child.Status, 1); removed.push(path) },
      GetFolder: path => ({Files: {Count: kept}, SubFolders: {Count: 0}, ParentFolder: {Path: '.'}, Delete() { removed.push(path) }}),
    }
    const script = 'Fixture Folder/ForeverLink-remove.js'
    const context = {
      ActiveXObject: function (type) { return type === 'WScript.Shell' ? shell : files },
      WScript: {ScriptFullName: script, Sleep: () => { child.Status = 1 }, Quit: code => { throw Error('exit ' + code) }},
    }
    if (status) assert.throws(() => runInNewContext(source, context), new RegExp('exit ' + status))
    else runInNewContext(source, context)
    assert.deepEqual(removed, status ? [] : ['Fixture Folder/ForeverLink.exe',
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\ForeverLink\\', script, ...kept ? [] : ['Fixture Folder']])
  }
})

test('signing refuses missing credentials before starting a build', {skip: process.platform === 'win32'}, () => {
  for (const args of [[], ['Developer ID Application: Fixture'], ['', 'fixture']]) {
    assert.throws(() => execFileSync('bash', ['tools/sign-macos.sh', ...args], {cwd: root, stdio: 'pipe'}),
      error => error.status === 64 && /identity.*profile/i.test(error.stderr))
  }
})
