// Checks the wowforeverlink.com homepage Worker: routes, headers, both languages, the six setup
// guides, the required disclaimer, and wording the site must never use.
import assert from 'node:assert/strict'
import {verifySiteDownloads} from '../server/deploy.mjs'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync, mkdtempSync, rmSync} from 'node:fs'
import {readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {handle} from '../site/router.mjs'
import {MCP_URL, PAIRING} from '../site/pages.mjs'

const hero = await readFile(new URL('../site/assets/hero.jpg', import.meta.url))
const font = await readFile(new URL('../site/assets/cinzel.woff2', import.meta.url))
const get = (path, init = {}, host = 'wowforeverlink.com') => handle(new Request(`https://${host}${path}`, init), {hero, font})
const page = async path => {
  const response = await get(path)
  assert.equal(response.status, 200, path)
  assert.equal(response.headers.get('Content-Type'), 'text/html; charset=utf-8', path)
  const csp = response.headers.get('Content-Security-Policy')
  assert.match(csp, /default-src 'none'/, path)
  assert.doesNotMatch(csp, /script-src/, path)
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff', path)
  return response.text()
}

const en = await page('/')
const zh = await page('/zh')
const privacy = await page('/zh/privacy')
assert.equal(await page('/zh/'), zh)
assert.equal(await page('/index.html'), en)

assert.match(en, /<html lang="en">/)
assert.match(zh, /<html lang="zh-CN">/)
assert.match(privacy, /<html lang="zh-CN">/)
assert.match(en, /<ul class="feats"><li><b>Read-only<\/b>.*<li><b>Near-live<\/b>/s)
assert.match(zh, /<ul class="feats"><li><b>只读<\/b>.*<li><b>近实时<\/b>/s)
assert.doesNotMatch(en, /read-only and live|>live</i, 'say near-live, not live')
assert.match(en, /<h1>.*<span class="wf">WoW Forever<\/span>.*<\/h1>/s)
assert.match(zh, /<h1>.*<span class="wf">魔兽世界：无限<\/span>.*<\/h1>/s)
assert.ok(!zh.replace(/<script[\s\S]*?<\/script>|<head>[\s\S]*?<\/head>/g, '').includes('WoW Forever'), 'zh body uses 魔兽世界：无限')
for (const html of [en, zh]) {
  const ldJson = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1])
  const types = ldJson['@graph'].map(node => node['@type'])
  for (const type of ['Organization', 'WebSite', 'SoftwareApplication', 'FAQPage']) assert.ok(types.includes(type), type)
  const faq = ldJson['@graph'].find(node => node['@type'] === 'FAQPage').mainEntity
  assert.equal(faq.length, (html.match(/<details class="reveal"/g) || []).length)
  assert.match(html, /<meta name="twitter:title"/)
}
assert.match(en, /Unofficial fan project by Just Joe Technologies Inc\., not affiliated with or endorsed by Blizzard Entertainment\./)
assert.match(zh, /与暴雪娱乐无关/)
assert.match(privacy, /与暴雪娱乐无关/)

for (const html of [en, zh]) {
  assert.ok(html.includes(MCP_URL), 'MCP URL')
  assert.ok(html.includes(PAIRING), 'pairing page')
  assert.ok(html.includes('https://mcp.wowforeverlink.com/icon.png'), 'brand icon')
}
for (const [html, names] of [[en, ['ChatGPT', 'Claude', 'WorkBuddy', 'Doubao', 'Qwen Work', 'Kimi']], [zh, ['ChatGPT', 'Claude', 'WorkBuddy', '豆包', '千问办公', 'Kimi']]]) {
  for (const app of names) assert.match(html, new RegExp(`<label for="app-[a-z]+">(?:<svg[\\s\\S]*?</svg>|<img[^>]*>)?[^<]*${app}`), app)
  for (const site of ['curseforge.com/wow/addons/foreverlink', 'addons.wago.io/addons/foreverlink', 'wowinterface.com/downloads/info27374']) {
    assert.ok(html.includes(site), site)
  }
  for (const id of ['answers', 'start', 'connect', 'addons', 'data']) assert.ok(html.includes(`id="${id}"`), id)
  assert.ok(html.includes('https://github.com/hubeiqiao/foreverlink'), 'GitHub')
  const policyPrefix = html === zh ? '/zh' : 'https://mcp.wowforeverlink.com'
  assert.ok(html.includes(`href="${policyPrefix}/terms"`), 'terms')
  assert.ok(html.includes(`href="${policyPrefix}/support"`), 'support')
  assert.doesNotMatch(html.replace(/<script type="application\/ld\+json">[^<]*<\/script>/g, ""), /<script/i)
  // Game icons load from the icon CDN; the repository holds none.
  assert.match(html, /src="https:\/\/wow\.zamimg\.com\/images\/wow\/icons\/large\/inv_misc_bag_08\.jpg"/)
  assert.ok(html.includes('url("/hero.jpg")') && html.includes('/fonts/cinzel.woff2'), 'hero and font')
}
assert.ok(en.includes('https://mcp.wowforeverlink.com/privacy'), 'English privacy')
for (const path of ['/zh/terms', '/zh/support']) {
  const localized = await get(path)
  assert.equal(localized.status, 302)
  assert.equal(localized.headers.get('Location'), 'https://mcp.wowforeverlink.com' + path)
}

assert.ok(zh.includes('href="/zh/privacy"'), 'Chinese privacy')
assert.match(en, /Allow read access/)
assert.match(zh, /允许读取/)
assert.match(zh, /尽快点 <strong>允许读取<\/strong>/)
assert.match(zh, /默认是关闭的/)
assert.match(zh, /「工作」模式/)
assert.match(en, /Official ChatGPT app in review/)
assert.match(zh, /ChatGPT 官方插件审核中/)
for (const html of [en, zh]) {
  for (const slug of ['questie', 'auctionator', 'journalator', 'syndicator', 'bagbrother', 'bagnon', 'dungeonsforever', 'nova-instance-tracker', 'atlasloot-continued', 'attune', 'tamed']) {
    assert.ok(html.includes(`href="https://www.curseforge.com/wow/addons/${slug}"`), slug)
  }
  for (const app of ['https://chatgpt.com', 'https://claude.ai', 'https://www.workbuddy.cn/', 'https://www.doubao.com/download/desktop', 'https://qwenwork.cn/', 'https://www.kimi.com/products/download']) {
    assert.ok(html.includes(`href="${app}"`), app)
  }
  assert.equal((html.match(/type="radio" name="app"/g) || []).length, 6)
}

// Never call Forever a private server or mention a realm.
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
assert.equal(pkg.scripts.site, 'node server/deploy.mjs --site')
for (const [name, html] of Object.entries({en, zh, privacy})) {
  assert.doesNotMatch(html, /private server|私服|\brealms?\b/i, name)
}

// Routing
let response = await get('/connect?x=1', {}, 'www.wowforeverlink.com')
assert.equal(response.status, 301)
assert.equal(response.headers.get('Location'), 'https://wowforeverlink.com/connect?x=1')
for (const path of ['/privacy', '/terms', '/support', '/icon.png']) {
  response = await get(path)
  assert.equal(response.status, 302, path)
  assert.equal(response.headers.get('Location'), 'https://mcp.wowforeverlink.com' + path)
}
for (const path of ['/mcp', '/authorize', '/token', '/register', '/.well-known/oauth-authorization-server']) {
  assert.equal((await get(path)).status, 404, path)
}
response = await get('/hero.jpg')
assert.equal(response.headers.get('Content-Type'), 'image/jpeg')
assert.deepEqual(Buffer.from(await response.arrayBuffer()), hero)
response = await get('/fonts/cinzel.woff2')
assert.equal(response.headers.get('Content-Type'), 'font/woff2')
assert.match(response.headers.get('Cache-Control'), /immutable/)
assert.match((await get('/')).headers.get('Content-Security-Policy'), /img-src 'self' https:\/\/mcp\.wowforeverlink\.com https:\/\/wow\.zamimg\.com https:\/\/glama\.ai; font-src 'self'; media-src 'self'/)
response = await get('/', {method: 'POST', body: 'x'})
assert.equal(response.status, 405)
response = await get('/', {method: 'HEAD'})
assert.equal(response.status, 200)
assert.equal(await response.text(), '')
assert.match(await (await get('/robots.txt')).text(), /User-agent: GPTBot\nAllow: \/[\s\S]*Sitemap: https:\/\/wowforeverlink\.com\/sitemap\.xml/)
const llmsTxt = await get('/llms.txt')
assert.match(llmsTxt.headers.get('Content-Type'), /text\/markdown/)
const llmsBody = await llmsTxt.text()
assert.match(llmsBody, /^# ForeverLink\n\n> /)
assert.ok(llmsBody.includes('https://mcp.wowforeverlink.com/mcp') && !/<[a-z]/.test(llmsBody))
assert.match(await (await get('/sitemap.xml')).text(), /hreflang="zh-CN" href="https:\/\/wowforeverlink\.com\/zh"/)
assert.match(await (await get('/sitemap.xml')).text(), /<loc>https:\/\/wowforeverlink\.com\/zh\/privacy<\/loc>/)

// The English policy links the translation, and both describe self-hosted and local setups.
const policy = await readFile(new URL('../cloud/privacy.html', import.meta.url), 'utf8')
assert.ok(policy.includes('https://wowforeverlink.com/zh/privacy'))
assert.match(policy, /Self-hosted and local setups/)
assert.match(privacy, /自托管与本地模式/)

console.log('site ok')

for (const html of [await (await get('/')).text(), await (await get('/zh')).text()]) {
  assert.ok(html.includes('<a class="glama" href="https://glama.ai/mcp/connectors/io.github.hubeiqiao/foreverlink"><img src="https://glama.ai/mcp/connectors/io.github.hubeiqiao/foreverlink/badges/score.svg" alt="ForeverLink MCP connector on Glama"'))
}

// The launch film is served from site/public (Workers static assets), one cut per language.
{
  const {statSync} = await import('node:fs')
  for (const [path, lang] of [['/', 'en'], ['/zh', 'zh']]) {
    const html = await (await get(path)).text()
    assert.ok(html.includes(`<video src="/media/film-${lang}.mp4" poster="/media/film-${lang}.jpg" autoplay muted loop playsinline`), lang)
    assert.match(html, /"@type":"VideoObject"/)
    for (const ext of ['mp4', 'jpg']) assert.ok(statSync(new URL(`../site/public/media/film-${lang}.${ext}`, import.meta.url)).size > 10000)
  }
}

// Range requests on the film (Safari needs 206).
{
  const {readFileSync} = await import('node:fs')
  const bytes = readFileSync(new URL('../site/public/media/film-en.mp4', import.meta.url))
  const methods = []
  const files = {fetch: async req => {
    methods.push(req.method)
    if (new URL(req.url).pathname !== '/media/film-en.mp4') return new Response('no', {status: 404})
    return new Response(req.method === 'HEAD' ? null : bytes, {headers: {'Content-Type': 'video/mp4', 'Content-Length': String(bytes.length)}})
  }}
  const at = (range, path = '/media/film-en.mp4') => handle(new Request(`https://wowforeverlink.com${path}`, {headers: range ? {Range: range} : {}}), {files})
  let r = await at('bytes=0-1')
  assert.equal(r.status, 206); assert.equal(r.headers.get('Content-Range'), `bytes 0-1/${bytes.length}`); assert.equal((await r.arrayBuffer()).byteLength, 2)
  r = await at('bytes=100-')
  assert.equal(r.status, 206); assert.equal((await r.arrayBuffer()).byteLength, bytes.length - 100)
  r = await at('bytes=-10')
  assert.equal(r.status, 206); assert.equal((await r.arrayBuffer()).byteLength, 10)
  assert.equal((await at(`bytes=${bytes.length}-`)).status, 416)
  r = await at(null)
  assert.equal(r.status, 200); assert.equal(r.headers.get('Accept-Ranges'), 'bytes')
  assert.equal((await at(null, '/media/nope.mp4')).status, 404)
  const head = await handle(new Request('https://wowforeverlink.com/media/film-en.mp4', {method: 'HEAD'}), {files})
  assert.equal(methods.at(-1), 'HEAD')
  assert.equal(head.headers.get('Content-Length'), String(bytes.length))
  assert.equal(await head.text(), '')
}

const english = await (await get('/')).text()
assert.match(english, /characters in the selected WoW account/i)
assert.match(english, /Log in<[^\n]+Addon only: <a href="https:\/\/www\.curseforge\.com\//)
assert.match(english, /Addon only: [^\n]+<a href="https:\/\/addons\.wago\.io\//)

assert.match(english, /Run the helper<[^\n]+<strong>Approve and link this browser<\/strong>, then <strong>Confirm link/)
assert.match(english, /My AI uses another browser: copy link/)
const chinese = await (await get('/zh')).text()
assert.match(chinese, /运行助手<[^\n]+<strong>批准并关联此浏览器<\/strong>，再点击<strong>确认关联/)
assert.match(chinese, /我的 AI 使用其他浏览器：复制链接/)

// Assistant logos and the display font.
for (const path of ['/', '/zh']) {
  const html = await (await get(path)).text()
  for (const logo of ['workbuddy.svg', 'doubao.png', 'qwenwork.png', 'kimi.png']) assert.ok(html.includes(`src="/logos/${logo}"`), logo)
  assert.equal((html.match(/<label for="app-[a-z]+">(<svg class="logo-svg"|<img class="logo-img")/g) || []).length, 6)
}
assert.equal((await handle(new Request('https://wowforeverlink.com/fonts/cinzel-decorative.woff2'), {display: new Uint8Array([1])})).headers.get('Content-Type'), 'font/woff2')

// Immutable helper selection ignores releases that are incomplete, mutable or disagree with the manifest.
{
  const proxy = (path, upstream, init) => handle(new Request(`https://wowforeverlink.com/download/${path}`, init), {upstream})
  const names = {'ForeverLinkSetup.exe': 'MZ', 'ForeverLinkSetup-macos': 'Mach-O', 'SHA256SUMS.txt': 'checksum'}
  const manifest = {version: 1, tag: 'v1.2.3', assets: Object.fromEntries(Object.entries(names)
    .map(([name, body]) => [name, {size: body.length, sha256: 'a'.repeat(64)}]))}
  const good = {tag_name: manifest.tag, immutable: true, assets: [
    {name: 'helper-manifest.json', size: 500},
    ...Object.entries(manifest.assets).map(([name, meta]) => ({name, state: 'uploaded', size: meta.size, digest: 'sha256:' + meta.sha256})),
  ]}
  const calls = []
  let binaryFailure = false
  const upstream = async (url, options) => {
    calls.push(url)
    assert.equal(options.cf.cacheTtlByStatus['201-599'], -1)
    if (new URL(url).hostname === 'api.github.com') return Response.json([
      {tag_name: 'v1.2.5', immutable: true, assets: []},
      {...good, tag_name: 'v1.2.4', immutable: false}, good,
    ])
    assert.match(url, /\/download\/v1\.2\.3\//)
    if (url.endsWith('helper-manifest.json')) return Response.json(manifest)
    const body = names[url.split('/').at(-1)]
    return binaryFailure ? new Response(null, {status: 503}) : new Response(body, {headers: {'Content-Length': String(body.length)}})
  }
  const latest = await proxy('latest', upstream)
  assert.equal(await latest.text(), 'v1.2.3\n')
  assert.equal(latest.headers.get('Cache-Control'), 'public, max-age=60')
  const windows = await proxy('windows', upstream)
  assert.equal(windows.headers.get('X-ForeverLink-Release'), 'v1.2.3')
  assert.equal(await windows.text(), 'MZ')
  const mac = await proxy('mac?tag=v1.2.3', upstream)
  assert.match(mac.headers.get('Cache-Control'), /immutable/)
  assert.equal(mac.headers.get('X-ForeverLink-SHA256'), 'a'.repeat(64))
  assert.equal(await mac.text(), 'Mach-O')
  assert.equal(await (await proxy('sha256sums?tag=v1.2.3', upstream)).text(), 'checksum')
  assert.equal(await (await proxy('mac?tag=v1.2.3', upstream, {method: 'HEAD'})).text(), '')
  assert.equal(calls.length, 6)
  assert.equal(await verifySiteDownloads(upstream), 'v1.2.3')
  assert.equal((await proxy('mac?tag=v1%2F..', upstream)).status, 400)
  binaryFailure = true
  await assert.rejects(verifySiteDownloads(upstream), /complete immutable helper release/)
  for (const path of ['mac', 'windows']) {
    const response = await proxy(path, upstream)
    assert.equal(response.status, 503)
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.match(await response.text(), /Verified download unavailable.*\n已验证的下载暂不可用/)
  }
  assert.equal((await proxy('windows', async () => new Response(null, {status: 503}))).status, 503)
}

for (const url of ['https://www.wowforeverlink.com/', 'https://wowforeverlink.com/go', 'https://wowforeverlink.com/support']) {
  const response = await handle(new Request(url, {headers: {'Accept-Language': 'zh-CN'}}))
  assert.ok(response.headers.has('Strict-Transport-Security'))
}

// The Terminal installer verifies the binary before making it executable.
{
  const response = await get('/mac')
  assert.equal(response.status, 200)
  assert.match(response.headers.get('Content-Type'), /^text\/(plain|x-shellscript)/)
  const script = await response.text()
  assert.ok(script.startsWith('#!/bin/bash\n'))
  assert.match(script, /set -euo pipefail/)
  assert.match(script, /SHA256SUMS\.txt/)
  assert.match(script, /shasum -a 256/)
  assert.match(script, /exec 3<\/dev\/tty/)
  assert.equal(await (await get('/mac', {method: 'HEAD'})).text(), '')

  if (process.platform !== 'win32') {
    const fixture = mkdtempSync(join(tmpdir(), 'flk-mac-route-'))
    const payload = '#!/bin/bash\nprintf "Synthetic helper ran with %s\\n" "$1"\n[[ ! -t 0 ]] && ! read -r input\n'
    const checksum = createHash('sha256').update(payload).digest('hex')
    const harness = `
defaults() { printf '(\\n    "%s",\\n    "en-US"\\n)\\n' "$TEST_LANGUAGE"; }
mktemp() { command mkdir "$TEST_TMP/download" && printf '%s\\n' "$TEST_TMP/download"; }
curl() {
  local url="\${!#}" output="\${@: -2:1}" asset
  printf '%s\\n' "$url" >> "$TEST_TMP/requests"
  case "$url" in
    https://wowforeverlink.com/download/latest)
      [[ "$TEST_FAILURE" != latest ]] || return 22
      printf 'v1.2.3\\n'
      return ;;
    https://github.com/*/releases/latest)
      printf '%s\\n' "\${url%/latest}/tag/v1.2.3"
      return ;;
    https://wowforeverlink.com/download/sha256sums?tag=v1.2.3|https://github.com/*/releases/download/v1.2.3/SHA256SUMS.txt) asset=sha256sums ;;
    https://wowforeverlink.com/download/mac?tag=v1.2.3|https://github.com/*/releases/download/v1.2.3/ForeverLinkSetup-macos) asset=mac ;;
    *) exit 90 ;;
  esac
  if [[ "$url" == https://wowforeverlink.com/* && "$asset" == "$TEST_FAILURE" ]]; then return 22; fi
  if [[ "$asset" == mac ]]; then
    printf '%s' "$TEST_PAYLOAD" > "$output"
  else
    printf '%s  ForeverLinkSetup-macos\\n' "$TEST_SUM" > "$output"
  fi
}
: > "$TEST_TMP/requests"
source /dev/stdin
`
    const run = (input, sum, language, failure = '') => spawnSync('bash', ['-c', harness, 'bash', '--dry-run'], {
      input, detached: true, encoding: 'utf8',
      env: {...process.env, TEST_TMP: fixture, TEST_PAYLOAD: payload, TEST_SUM: sum, TEST_LANGUAGE: language, TEST_FAILURE: failure},
    })
    const requests = async () => (await readFile(join(fixture, 'requests'), 'utf8')).trim().split('\n')
    const site = 'https://wowforeverlink.com/download'
    const releases = 'https://github.com/hubeiqiao/foreverlink/releases'
    const siteRequests = [`${site}/latest`, `${site}/sha256sums?tag=v1.2.3`, `${site}/mac?tag=v1.2.3`]
    try {
      const good = run(script, checksum, 'en-US')
      assert.equal(good.status, 0, good.stderr)
      assert.match(good.stdout, /Synthetic helper ran with --dry-run/)
      assert.deepEqual(await requests(), siteRequests)
      assert.ok(!existsSync(join(fixture, 'download')))

      for (const [failure, after, fallback] of [
        ['sha256sums', 1, `${releases}/download/v1.2.3/SHA256SUMS.txt`],
        ['mac', 2, `${releases}/download/v1.2.3/ForeverLinkSetup-macos`],
      ]) {
        const retry = run(script, checksum, 'en-US', failure)
        assert.equal(retry.status, 0, retry.stderr)
        const expected = [...siteRequests]
        expected.splice(after + 1, 0, fallback)
        assert.deepEqual(await requests(), expected)
      }

      const noManifest = run(script, checksum, 'en-US', 'latest')
      assert.equal(noManifest.status, 1)
      assert.deepEqual(await requests(), [siteRequests[0]])

      const mismatch = run(script, '0'.repeat(64), 'zh-Hans-CN')
      assert.equal(mismatch.status, 1, mismatch.stderr)
      assert.match(mismatch.stderr, /SHA-256 校验失败/)
      assert.doesNotMatch(mismatch.stdout, /Synthetic helper ran/)
      assert.deepEqual(await requests(), siteRequests)
      assert.ok(!existsSync(join(fixture, 'download')))

      const truncated = run(script.slice(0, script.lastIndexOf('}')), checksum, 'en-US')
      assert.notEqual(truncated.status, 0)
      assert.match(truncated.stderr, /unexpected end of file/)
      assert.equal(truncated.stdout, '')
      assert.ok(!existsSync(join(fixture, 'download')))
    } finally {
      rmSync(fixture, {recursive: true, force: true})
    }
  }
}
