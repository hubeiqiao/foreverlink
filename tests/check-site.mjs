// Checks the wowforeverlink.com homepage Worker: routes, headers, both languages, the six setup
// guides, the required disclaimer, and wording the site must never use.
import assert from 'node:assert/strict'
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
  assert.ok(html.includes('https://mcp.wowforeverlink.com/terms'), 'terms')
  assert.ok(html.includes('https://mcp.wowforeverlink.com/support'), 'support')
  assert.doesNotMatch(html.replace(/<script type="application\/ld\+json">[^<]*<\/script>/g, ""), /<script/i)
  // Game icons load from the icon CDN; the repository holds none.
  assert.match(html, /src="https:\/\/wow\.zamimg\.com\/images\/wow\/icons\/large\/inv_misc_bag_08\.jpg"/)
  assert.ok(html.includes('url("/hero.jpg")') && html.includes('/fonts/cinzel.woff2'), 'hero and font')
}
assert.ok(en.includes('https://mcp.wowforeverlink.com/privacy'), 'English privacy')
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
assert.equal(pkg.scripts.site, 'wrangler deploy -c site/wrangler.site.toml')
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
  const files = {fetch: async req => new URL(req.url).pathname === '/media/film-en.mp4'
    ? new Response(bytes, {headers: {'Content-Type': 'video/mp4'}}) : new Response('no', {status: 404})}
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
}

// Assistant logos and the display font.
for (const path of ['/', '/zh']) {
  const html = await (await get(path)).text()
  for (const logo of ['workbuddy.svg', 'doubao.png', 'qwenwork.png', 'kimi.png']) assert.ok(html.includes(`src="/logos/${logo}"`), logo)
  assert.equal((html.match(/<label for="app-[a-z]+">(<svg class="logo-svg"|<img class="logo-img")/g) || []).length, 6)
}
assert.equal((await handle(new Request('https://wowforeverlink.com/fonts/cinzel-decorative.woff2'), {display: new Uint8Array([1])})).headers.get('Content-Type'), 'font/woff2')

// /go follows the player's language; /download/windows serves the helper from this domain or falls back to /go.
{
  const go = lang => handle(new Request('https://wowforeverlink.com/go', {headers: {'Accept-Language': lang}}))
  assert.equal((await go('zh-CN,zh;q=0.9')).headers.get('Location'), 'https://wowforeverlink.com/zh#start')
  assert.equal((await go('en-US')).headers.get('Location'), 'https://wowforeverlink.com/#start')
  const exe = upstream => handle(new Request('https://wowforeverlink.com/download/windows'), {upstream})
  const ok = await exe(async url => { assert.match(url, /releases\/latest\/download\/ForeverLinkSetup\.exe$/); return new Response('MZ', {headers: {'Content-Length': '2'}}) })
  assert.equal(ok.status, 200)
  assert.match(ok.headers.get('Content-Disposition'), /ForeverLinkSetup\.exe/)
  assert.equal(await ok.text(), 'MZ')
  assert.equal((await exe(async () => new Response('', {status: 404}))).headers.get('Location'), 'https://wowforeverlink.com/go')
  assert.equal((await exe(async () => { throw new Error('offline') })).headers.get('Location'), 'https://wowforeverlink.com/go')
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
  assert.equal(await (await get('/mac', {method: 'HEAD'})).text(), '')

  if (process.platform !== 'win32') {
    const fixture = mkdtempSync(join(tmpdir(), 'flk-mac-route-'))
    const payload = '#!/bin/bash\nprintf "Synthetic helper ran with %s\\n" "$1"\n'
    const checksum = createHash('sha256').update(payload).digest('hex')
    const harness = `
defaults() { printf '(\\n    "%s",\\n    "en-US"\\n)\\n' "$TEST_LANGUAGE"; }
mktemp() { command mkdir "$TEST_TMP/download" && printf '%s\\n' "$TEST_TMP/download"; }
curl() {
  local url="\${!#}" output="\${@: -2:1}"
  case "$url" in
    */releases/latest) printf '%s\\n' "\${url%/latest}/tag/v1.2.3" ;;
    */releases/download/v1.2.3/SHA256SUMS.txt) printf '%s  ForeverLinkSetup-macos\\n' "$TEST_SUM" > "$output" ;;
    */releases/download/v1.2.3/ForeverLinkSetup-macos) printf '%s' "$TEST_PAYLOAD" > "$output" ;;
    *) exit 90 ;;
  esac
}
source /dev/stdin
`
    const run = (input, sum, language) => spawnSync('bash', ['-c', harness, 'bash', '--dry-run'], {
      input, encoding: 'utf8', env: {...process.env, TEST_TMP: fixture, TEST_PAYLOAD: payload, TEST_SUM: sum, TEST_LANGUAGE: language},
    })
    try {
      const good = run(script, checksum, 'en-US')
      assert.equal(good.status, 0, good.stderr)
      assert.match(good.stdout, /Synthetic helper ran with --dry-run/)
      assert.ok(!existsSync(join(fixture, 'download')))

      const mismatch = run(script, '0'.repeat(64), 'zh-Hans-CN')
      assert.equal(mismatch.status, 1, mismatch.stderr)
      assert.match(mismatch.stderr, /SHA-256 校验失败/)
      assert.doesNotMatch(mismatch.stdout, /Synthetic helper ran/)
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
