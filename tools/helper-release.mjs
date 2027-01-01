// Decide whether a release needs a new helper program or carries the published one, and take that one.
// data/helper-release.json names the release that built the helper. An addon-only release leaves it unchanged.
//   node tools/helper-release.mjs plan                 writes reuse, tag and version to GITHUB_OUTPUT
//   node tools/helper-release.mjs fetch <file> <tag>   puts the verified published file into dist/
import {execFileSync, spawnSync} from 'node:child_process'
import {appcast, updateFiles, numeric, newer, validNotes} from '../site/appcast.mjs'
import {complete, releaseNotes} from '../site/changes.mjs'
import {createPrivateKey, createPublicKey, sign, createHash} from 'node:crypto'
import {appendFileSync, copyFileSync, mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'

// Everything that ends up in the program or builds it, except the bundled addon: setup never puts that over a newer one.
export const INPUTS = ['companion/', 'installer/', 'data/forever_content.json', 'data/data-catalog.json', 'public/icon.png', 'site/assets/hero.jpg', 'site/assets/cinzel.woff2', 'site/assets/Cinzel-OFL.txt', 'site/assets/gkai00mp.ttf', 'site/assets/ARPHICPL.TXT', 'site/public/logos/', 'tools/sign-macos.sh', 'examples/forever.config.example.json', 'public/favicon.ico']
const VERSION_FILE = 'data/helper-release.json'

export function planHelper({cwd = process.cwd(), published, tag}) {
  const git = (...args) => spawnSync('git', args, {cwd, encoding: 'utf8'})
  if (tag && git('cat-file', '-e', 'HEAD:data/data-catalog.json').status !== 0)
    throw new Error('A release requires data/data-catalog.json.')
  const show = ref => {
    const {status, stdout, stderr} = git('show', `${ref}:${VERSION_FILE}`)
    if (status) throw new Error(`Could not read ${VERSION_FILE} at ${ref}: ${stderr.trim()}`)
    return JSON.parse(stdout).version
  }
  const version = show('HEAD'), build = {reuse: false, tag: `v${version}`, version}
  const last = published.filter(name => /^v\d+\.\d+\.\d+$/.test(name) && name !== tag)
    .sort((a, b) => b.localeCompare(a, 'en', {numeric: true}))
    .find(name => git('merge-base', '--is-ancestor', name, 'HEAD').status === 0)
  const helper = last && show(last)
  if (last && published.includes(`v${helper}`)) {
    const diff = git('diff', '--quiet', `v${helper}`, 'HEAD', '--', ...INPUTS)
    if (diff.status > 1 || diff.status === null) throw new Error(`Could not compare with v${helper}: ${diff.stderr.trim()}`)
    if (!diff.status) {
      if (version !== helper) throw new Error(`The helper did not change since v${helper}. Leave ${VERSION_FILE} at ${helper}, so this release carries the published program.`)
      return {reuse: true, tag: `v${helper}`, version}
    }
  }
  if (tag && tag !== `v${version}`) throw new Error(`This release needs a new helper program. Set ${VERSION_FILE} to ${tag.slice(1)} before tagging.`)
  return build
}

export function fetchHelper({file, tag, repository, out = 'dist', gh = args => execFileSync('gh', args, {stdio: ['ignore', 'inherit', 'inherit']})}) {
  mkdirSync(dirname(join(out, file)), {recursive: true})
  const dir = mkdtempSync(join(out, '..', 'published-'))
  try {
    gh(['release', 'download', tag, '--repo', repository, '--dir', dir, '--pattern', file, '--pattern', 'SHA256SUMS.txt', '--pattern', 'helper-manifest.json'])
    const bytes = readFileSync(join(dir, file)), sha256 = createHash('sha256').update(bytes).digest('hex')
    const manifest = JSON.parse(readFileSync(join(dir, 'helper-manifest.json'), 'utf8')), asset = manifest.assets?.[file]
    if (manifest.tag !== tag || asset?.sha256 !== sha256 || asset.size !== bytes.length ||
        !readFileSync(join(dir, 'SHA256SUMS.txt'), 'utf8').split(/\r?\n/).includes(`${sha256}  ${file}`))
      throw new Error(`${file} of ${tag} does not match its published checksum.`)
    gh(['attestation', 'verify', join(dir, file), '--repo', repository, '--signer-workflow', `${repository}/.github/workflows/helper.yml`, '--source-ref', `refs/tags/${tag}`])
    copyFileSync(join(dir, file), join(out, file))
    return sha256
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
}

// Only the final release job receives the private key. Never pass it as an argument or write it out.
function signingKey(secret, expected) {
  const key = createPrivateKey({key: Buffer.from(secret, 'base64'), format: 'der', type: 'pkcs8'})
  const publicKey = createPublicKey(key).export({type: 'spki', format: 'der'}).subarray(-32).toString('base64')
  if (key.asymmetricKeyType !== 'ed25519' || publicKey !== expected) throw new Error('Update key mismatch')
  return key
}

export function releaseManifest(tag, helper, files, secret, expected, markdown = readFileSync(new URL('../docs/RELEASE-NOTES.md', import.meta.url), 'utf8')) {
  if (!tag.startsWith('v') || !numeric.test(tag.slice(1)) || !numeric.test(helper) || newer(helper, tag.slice(1)))
    throw new Error('Invalid release versions')
  const assets = Object.fromEntries(Object.entries(files).map(([name, bytes]) =>
    [name, {size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')}]))
  const doc = {tag, version: 1, assets}
  if (!secret) return doc
  const key = signingKey(secret, expected)
  const signature = bytes => sign(null, bytes, key).toString('base64')
  // The manifest keeps its own copy, so a later edit of the document cannot invalidate a signed feed.
  const section = releaseNotes(markdown).find(({version}) => version === helper)
  const notes = section && {en: section.en, zh: section.zh}
  if (!notes || !complete(section) || !validNotes(notes)) throw new Error(`docs/RELEASE-NOTES.md needs "## ${helper}" in English and Chinese`)
  doc.updates = {helper, publicKey: expected, notes, feeds: {}}
  for (const [platform, name] of Object.entries(updateFiles)) {
    if (!files[name]) continue
    assets[name].edSignature = signature(files[name])
    doc.updates.feeds[platform] = signature(Buffer.from(appcast(doc, platform)))
  }
  if (Buffer.byteLength(JSON.stringify(doc)) > 4000) throw new Error(`The notes of ${helper} are too long for the update window`)
  return doc
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, file, tag] = process.argv.slice(2), {GITHUB_REPOSITORY: repository, GITHUB_OUTPUT: output, GITHUB_REF: ref = ''} = process.env
  if (command === 'manifest') {
    const files = Object.fromEntries(process.argv.slice(3).map(path => [path.split('/').pop(), readFileSync(path)]))
    const doc = releaseManifest(process.env.TAG, process.env.HELPER_TAG.slice(1), files,
      process.env.FOREVERLINK_UPDATE_PRIVATE_KEY, process.env.FOREVERLINK_UPDATE_PUBLIC_KEY)
    writeFileSync('helper-manifest.json', JSON.stringify(doc) + '\n')
  } else if (command === 'plan') {
    const releases = JSON.parse(execFileSync('gh', ['release', 'list', '--repo', repository, '--limit', '200', '--json', 'tagName,isDraft,isPrerelease,isImmutable'], {encoding: 'utf8'}))
    const published = releases.filter(r => r.isImmutable && !r.isDraft && !r.isPrerelease).map(r => r.tagName)
    const plan = planHelper({published, tag: ref.startsWith('refs/tags/v') ? ref.slice('refs/tags/'.length) : undefined})
    console.log(plan.reuse ? `The helper did not change. Taking the published files of ${plan.tag}.` : `Building helper ${plan.version}.`)
    if (output) appendFileSync(output, Object.entries(plan).map(([key, value]) => `${key}=${value}\n`).join(''))
  } else if (command === 'fetch' && file && tag) console.log(`${file} of ${tag}: ${fetchHelper({file, tag, repository})}`)
  else throw new Error('Use: helper-release.mjs plan | fetch <file> <tag>')
}
