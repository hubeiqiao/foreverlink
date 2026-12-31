// Decide whether a release needs a new helper program or carries the published one, and take that one.
// data/helper-release.json names the release that built the helper. An addon-only release leaves it unchanged.
//   node tools/helper-release.mjs plan                 writes reuse, tag and version to GITHUB_OUTPUT
//   node tools/helper-release.mjs fetch <file> <tag>   puts the verified published file into dist/
import {execFileSync, spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'

// Everything that ends up in the program or builds it, except the bundled addon: setup never puts that over a newer one.
export const INPUTS = ['companion/', 'installer/', 'data/forever_content.json', 'data/data-catalog.json', 'public/icon.png', 'tools/sign-macos.sh', 'examples/forever.config.example.json', 'public/favicon.ico']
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, file, tag] = process.argv.slice(2), {GITHUB_REPOSITORY: repository, GITHUB_OUTPUT: output, GITHUB_REF: ref = ''} = process.env
  if (command === 'plan') {
    const releases = JSON.parse(execFileSync('gh', ['release', 'list', '--repo', repository, '--limit', '200', '--json', 'tagName,isDraft,isPrerelease,isImmutable'], {encoding: 'utf8'}))
    const published = releases.filter(r => r.isImmutable && !r.isDraft && !r.isPrerelease).map(r => r.tagName)
    const plan = planHelper({published, tag: ref.startsWith('refs/tags/v') ? ref.slice('refs/tags/'.length) : undefined})
    console.log(plan.reuse ? `The helper did not change. Taking the published files of ${plan.tag}.` : `Building helper ${plan.version}.`)
    if (output) appendFileSync(output, Object.entries(plan).map(([key, value]) => `${key}=${value}\n`).join(''))
  } else if (command === 'fetch' && file && tag) console.log(`${file} of ${tag}: ${fetchHelper({file, tag, repository})}`)
  else throw new Error('Use: helper-release.mjs plan | fetch <file> <tag>')
}
