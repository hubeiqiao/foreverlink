// Routes for wowforeverlink.com and www.wowforeverlink.com. A separate Worker from ForeverLink Cloud
// (mcp.wowforeverlink.com), so the MCP endpoint and OAuth never route through it.
// assets: {hero, font} as ArrayBuffers and {notes} as text; worker.mjs supplies the bundled files, tests supply their own.
import {pages, llms, llmsFull, SITE, CLOUD, ICON_CDN, REPO, DOWNLOAD_START, scriptsFor} from './pages.mjs'
import {answerPages} from './answers.mjs'
import {appcast, newer, numeric, signedXml, updateFiles, validNotes} from './appcast.mjs'
import {changesPage} from './changes.mjs'
import {withheldTags} from '../server/helper-offer.mjs'
import {privacyZh} from './privacy-zh.mjs'

const html = {...pages, '/zh/privacy': privacyZh}
const rendered = new Map()
const render = (path, selection, app) => {
  const key = (selection ? path + '?' + selection : path) + (app ? '#app' : '')
  const cached = rendered.get(key)
  if (cached) return cached
  const body = html[path](selection, app)
  rendered.set(key, body)
  return body
}
const isHome = path => path === '/' || path === '/zh'

// Paths that live on the Cloud host. The MCP and OAuth paths are not here on purpose.
const cloudPages = new Set(['/privacy', '/terms', '/support', '/zh/terms', '/zh/support', '/icon.png', '/favicon.png', '/favicon.ico', '/apple-touch-icon.png'])

const security = {
  'Content-Security-Policy': `default-src 'none'; img-src 'self' ${CLOUD} ${ICON_CDN} https://glama.ai; font-src 'self'; media-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; script-src-attr 'none'`,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}

function respond(request, body, status, type, extra = {}) {
  return new Response(request.method === 'HEAD' ? null : body, {status, headers: {'Content-Type': type, ...security, ...extra}})
}

async function scriptHash(script) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script))
  return "'sha256-" + btoa(String.fromCharCode(...new Uint8Array(digest))) + "'"
}

const pageScriptHashes = new Map()
async function pageResponse(request, path, selection, app) {
  const headers = {'Cache-Control': 'public, max-age=300'}
  const scripts = scriptsFor(path)
  if (scripts.length) {
    const hashes = await Promise.all(scripts.map(script => {
      if (!pageScriptHashes.has(script)) pageScriptHashes.set(script, scriptHash(script))
      return pageScriptHashes.get(script)
    }))
    headers['Content-Security-Policy'] = `${security['Content-Security-Policy']}; script-src ${hashes.join(' ')}`
  }
  return respond(request, render(path, selection, app), 200, 'text/html; charset=utf-8', headers)
}

// Serves a static file with HTTP Range support. files.fetch is the Workers ASSETS binding (or a test stub).
export async function media(request, files, path, assets = {}) {
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') ?? '')
  const ranged = range && (range[1] || range[2])
  const url = new URL(path, SITE)
  const webp = path.endsWith('.webp')
  const type = webp ? 'image/webp' : path.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg'
  const base = {'Accept-Ranges': 'bytes', 'Cache-Control': webp ? 'public, max-age=2592000' : 'public, max-age=604800'}
  const {cache, version, waitUntil} = assets
  const cacheKey = new URL(url)
  if (version) cacheKey.searchParams.set('assetVersion', version)
  if (ranged && request.method === 'GET' && cache && version) {
    const hit = await cache.match(new Request(cacheKey, {headers: {Range: range[0]}})).catch(() => null)
    if (hit?.status === 206) return respond(request, hit.body, 206, type, {...base,
      'Content-Range': hit.headers.get('Content-Range'), 'Content-Length': hit.headers.get('Content-Length')})
  }
  const file = await files.fetch(new Request(url, {method: request.method}))
  if (!file.ok) return respond(request, 'Not found\n', 404, 'text/plain; charset=utf-8')
  let length = Number(file.headers.get('Content-Length'))
  const contentType = webp ? type : file.headers.get('Content-Type') || type
  // Static Assets can stream a large file without Content-Length. A Range request still needs a 206
  // (Safari won't play video otherwise), so read the file to learn its size and slice it.
  if (ranged && !(length > 0) && request.method === 'GET' && file.body) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    length = bytes.length
    const start = range[1] ? Number(range[1]) : Math.max(0, length - Number(range[2]))
    const end = range[1] && range[2] ? Math.min(Number(range[2]), length - 1) : length - 1
    if (!(length > 0) || start >= length || start > end) return respond(request, null, 416, contentType, {...base, 'Content-Range': `bytes */${length}`})
    return respond(request, bytes.slice(start, end + 1), 206, contentType, {...base,
      'Content-Range': `bytes ${start}-${end}/${length}`, 'Content-Length': String(end - start + 1)})
  }
  if (!ranged || !(length > 0)) {
    const headers = length > 0 ? {...base, 'Content-Length': String(length)} : base
    const full = respond(request, file.body, 200, contentType, headers)
    if (request.method === 'GET' && full.body && cache && version && waitUntil && length > 0) {
      waitUntil(cache.put(new Request(cacheKey), full.clone()).catch(() => {}))
    }
    return full
  }
  const start = range[1] ? Number(range[1]) : Math.max(0, length - Number(range[2]))
  const end = range[1] && range[2] ? Math.min(Number(range[2]), length - 1) : length - 1
  if (start >= length || start > end) {
    void file.body?.cancel()
    return respond(request, null, 416, contentType, {...base, 'Content-Range': `bytes */${length}`})
  }
  const headers = {...base, 'Content-Range': `bytes ${start}-${end}/${length}`, 'Content-Length': String(end - start + 1)}
  if (request.method === 'HEAD') return respond(request, null, 206, contentType, headers)
  // Static Assets does not serve Range itself. Slice the stream and cancel it as soon as the range ends.
  const reader = file.body.getReader()
  let offset = 0
  const body = new ReadableStream({
    async pull(controller) {
      const {done, value} = await reader.read()
      if (done) { controller.close(); return }
      const next = offset + value.byteLength
      if (next > start) controller.enqueue(value.subarray(Math.max(0, start - offset), end - offset + 1))
      offset = next
      if (next > end) { controller.close(); await reader.cancel() }
    },
    cancel: reason => reader.cancel(reason),
  })
  return respond(request, body, 206, contentType, headers)
}

// The releases API supplies immutable tags and each attached asset's authenticated GitHub digest.
const repoPath = new URL(REPO).pathname
const releases = new URL(repoPath + '/releases', 'https://github.com').href
const releaseIndex = new URL('/repos' + repoPath + '/releases?per_page=20', 'https://api.github.com').href
const releaseTag = /^v[0-9][A-Za-z0-9._-]{0,63}$/
const assetTypes = {
  'ForeverLinkSetup.exe': 'application/vnd.microsoft.portable-executable',
  'ForeverLinkSetup-macos': 'application/octet-stream',
  'SHA256SUMS.txt': 'text/plain; charset=utf-8',
}
// Releases before the AI plugin lack it; a release stays eligible for the helpers and serves the plugin only when its entry checks out.
const macApp = 'ForeverLink-macos.dmg'
const optionalAssets = {[macApp]: 'application/x-apple-diskimage', 'ForeverLink-plugin.zip': 'application/zip'}
const assetRoutes = {'/download/mac/app': macApp, '/download/windows': 'ForeverLinkSetup.exe', '/download/mac': 'ForeverLinkSetup-macos',
  '/download/sha256sums': 'SHA256SUMS.txt', '/download/plugin': 'ForeverLink-plugin.zip'}
const cacheSuccess = seconds => ({cacheEverything: true, cacheTtlByStatus: {'200': seconds, '201-599': -1}})

async function upstreamFile(upstream, url, seconds, headers, method = 'GET') {
  try {
    const file = await upstream(url, {method, headers, signal: AbortSignal.timeout(6000), cf: cacheSuccess(seconds)})
    return file.status === 200 && !file.headers.has('Content-Range') ? file : null
  } catch { return null }
}

function unavailable(request) {
  return respond(request, 'Verified download unavailable. Try again shortly.\n已验证的下载暂不可用，请稍后重试。\n', 503,
    'text/plain; charset=utf-8', {'Cache-Control': 'no-store', 'Retry-After': '60'})
}

const isRecord = value => value != null && typeof value === 'object' && !Array.isArray(value)
const manifestName = 'helper-manifest.json'
const tagAsset = (tag, name) => `${releases}/download/${tag}/${name}`
const manifests = new WeakMap()
// GitHub's anonymous API allows 60 calls an hour per address, and Cloudflare addresses are shared, so a new
// instance can be refused. It then uses the releases another instance verified, or those verified at deploy time.
const savedReleases = 'https://wowforeverlink.com/download/verified-releases'

async function verifiedBefore({cache, releases: text}) {
  let atDeploy
  try { atDeploy = JSON.parse(text) } catch { /* A build without a deploy-time record. */ }
  const saved = await cache?.match(savedReleases).then(hit => hit?.json()).catch(() => null)
  return Array.isArray(saved) && saved.length ? saved : Array.isArray(atDeploy) ? atDeploy : []
}

export async function manifestsFor(upstream, known = {}) {
  const now = Date.now()
  const state = manifests.get(upstream) ?? {manifests: [], checked: 0, pending: null}
  manifests.set(upstream, state)
  if (now - state.checked < 60_000) return state.manifests
  state.pending ??= (async () => {
    const listing = await upstreamFile(upstream, releaseIndex, 60, {Accept: 'application/vnd.github+json', 'User-Agent': 'ForeverLink'})
    const entries = await listing?.json().catch(() => null)
    if (!Array.isArray(entries)) return state.manifests.length ? state.manifests : verifiedBefore(known)
    const next = []
    for (const release of entries.filter(entry => entry?.immutable === true && !entry.draft && !entry.prerelease &&
      releaseTag.test(entry.tag_name) && Array.isArray(entry.assets) && entry.assets.some(asset => asset.name === manifestName)).slice(0, 3)) {
      const {tag_name: tag, assets} = release
      const prior = state.manifests.find(item => item.tag === tag)
      if (prior) { next.push(prior); continue }
      const meta = assets.find(asset => asset.name === manifestName)
      if (!Number.isSafeInteger(meta.size) || meta.size < 1 || meta.size > 4096) continue
      const file = await upstreamFile(upstream, tagAsset(tag, manifestName), 60)
      const doc = await file?.json().catch(() => null)
      if (doc?.tag !== tag || doc.version !== 1 || !isRecord(doc.assets)) continue
      const published = name => {
        const entry = doc.assets[name]
        const asset = assets.find(asset => asset.name === name && asset.state === 'uploaded')
        return entry && Number.isSafeInteger(entry.size) && entry.size > 0 && /^[a-f0-9]{64}$/.test(entry.sha256 ?? '') &&
          asset?.size === entry.size && asset.digest === 'sha256:' + entry.sha256
      }
      if (!Object.keys(assetTypes).every(published)) continue
      for (const name of Object.keys(optionalAssets)) if (Object.hasOwn(doc.assets, name) && !published(name)) delete doc.assets[name]
      next.push(doc)
    }
    if (!next.length) return state.manifests.length ? state.manifests : verifiedBefore(known)
    state.checked = Date.now()
    state.manifests = next
    const saved = known.cache?.put(savedReleases, Response.json(next, {headers: {'Cache-Control': 'public, max-age=2592000'}})).catch(() => {})
    if (saved) known.waitUntil ? known.waitUntil(saved) : await saved
    return next
  })().finally(() => { state.pending = null })
  return state.pending
}

// Downloads can fall back to an older verified release. An update must use the current, complete release only.
async function updateFeed(request, upstream, platform, current) {
  const refuse = () => unavailable(request)
  if (!numeric.test(current)) return refuse()
  const index = await upstreamFile(upstream, releaseIndex, 0, {Accept: 'application/vnd.github+json', 'User-Agent': 'ForeverLink'})
  const entries = await index?.json().catch(() => null)
  if (!Array.isArray(entries)) return refuse()
  const release = entries.find(r => r && !r.draft && !r.prerelease)
  const tag = release?.tag_name, assets = release?.assets
  if (withheldTags[platform]?.includes(tag)) return refuse()
  if (!release?.immutable || typeof tag !== 'string' || !tag.startsWith('v') || !numeric.test(tag.slice(1)) || !Array.isArray(assets)) return refuse()
  const meta = assets.find(a => a?.name === manifestName && a.state === 'uploaded')
  if (!meta || !Number.isSafeInteger(meta.size) || meta.size < 1 || meta.size > 4096) return refuse()
  const file = await upstreamFile(upstream, tagAsset(tag, manifestName), 31536000)
  const raw = await file?.arrayBuffer().catch(() => null)
  if (raw?.byteLength !== meta.size) return refuse()
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', raw))
  if (meta.digest !== 'sha256:' + Array.from(hash, b => b.toString(16).padStart(2, '0')).join('')) return refuse()
  let doc
  try { doc = JSON.parse(new TextDecoder().decode(raw)) } catch { return refuse() }
  const version = doc?.updates?.helper
  if (doc?.tag !== tag || doc.version !== 1 || !isRecord(doc.assets) || typeof version !== 'string' ||
      !numeric.test(version) || !newer(version, current) || newer(version, tag.slice(1))) return refuse()
  const required = [...Object.keys(assetTypes), 'ForeverLink-plugin.zip', updateFiles[platform]]
  if (!required.every(name => Object.hasOwn(doc.assets, name)) ||
      !Object.keys(doc.assets).some(name => /^ForeverLink[-_.].+\.zip$/.test(name) && name !== 'ForeverLink-plugin.zip')) return refuse()
  for (const [name, item] of Object.entries(doc.assets)) {
    const asset = assets.find(a => a?.name === name && a.state === 'uploaded')
    if (!Number.isSafeInteger(item?.size) || item.size <= 0 || !/^[a-f0-9]{64}$/.test(item.sha256) ||
        asset?.size !== item.size || asset.digest !== 'sha256:' + item.sha256) return refuse()
  }
  if (!validNotes(doc.updates.notes)) return refuse()
  const signature = doc.updates.feeds?.[platform]
  if (![signature, doc.assets[updateFiles[platform]].edSignature].every(s => typeof s === 'string' && /^[\w+/]{86}==$/.test(s))) return refuse()
  const body = appcast(doc, platform)
  try {
    const decode = s => Uint8Array.from(atob(s), c => c.charCodeAt(0))
    const key = await crypto.subtle.importKey('raw', decode(doc.updates.publicKey), 'Ed25519', false, ['verify'])
    if (!await crypto.subtle.verify('Ed25519', key, decode(signature), new TextEncoder().encode(body))) return refuse()
  } catch { return refuse() }
  return respond(request, signedXml(body, signature), 200, 'application/rss+xml; charset=utf-8', {'Cache-Control': 'no-store'})
}

async function download(request, upstream, path, requestedTag, known) {
  if (requestedTag !== null && !releaseTag.test(requestedTag)) {
    return respond(request, 'A valid release tag is required\n', 400, 'text/plain; charset=utf-8')
  }
  const verified = await manifestsFor(upstream, known)
  const candidates = requestedTag ? verified.filter(item => item.tag === requestedTag) : verified
  if (path === '/download/latest') {
    return candidates.length ? respond(request, candidates[0].tag + '\n', 200, 'text/plain; charset=utf-8',
      {'Cache-Control': 'public, max-age=60'}) : unavailable(request)
  }
  const name = assetRoutes[path]
  for (const {tag, assets} of candidates) {
    if (name === updateFiles.windows && !requestedTag && withheldTags.windows.includes(tag)) continue
    if (!Object.hasOwn(assets, name)) continue
    const {size, sha256} = assets[name]
    const file = await upstreamFile(upstream, tagAsset(tag, name), 31536000, undefined, request.method)
    if (!file) continue
    if (Number(file.headers.get('Content-Length')) !== size) {
      await file.body?.cancel()
      continue
    }
    return respond(request, file.body, 200, assetTypes[name] ?? optionalAssets[name], releaseHeaders(tag, name, size, sha256, requestedTag))
  }
  return unavailable(request)
}

function releaseHeaders(tag, name, size, hash, pinned) {
  return {'Cache-Control': pinned ? 'public, max-age=31536000, immutable' : 'public, max-age=60', 'Content-Length': String(size),
    'Content-Disposition': `attachment; filename="${name}"`, 'X-ForeverLink-Release': tag, 'X-ForeverLink-SHA256': hash}
}

// Bash parses the whole block before executing it, including when curl's output is cut short.
const macSetup = `#!/bin/bash
{
set -euo pipefail

preferred=$(defaults read -g AppleLanguages 2>/dev/null || true)
preferred=$(printf '%s\\n' "$preferred" | awk 'NR == 2 { gsub(/^[[:space:]"]+|[",[:space:]]+$/, ""); print }')
case "\${preferred:-\${LC_ALL:-\${LC_MESSAGES:-\${LANG:-}}}}" in
  [zZ][hH]*)
    downloading='正在下载并校验 ForeverLink 安装程序…'
    download_error='无法下载 ForeverLink。请检查网络连接，稍后再试。'
    checksum_error='SHA-256 校验失败。安装程序未运行。'
    ;;
  *)
    downloading='Downloading and verifying ForeverLink Setup…'
    download_error='Could not download ForeverLink. Check your connection and try again later.'
    checksum_error='SHA-256 verification failed. Setup did not run.'
    ;;
esac
fail() { printf '%s\\n' "$1" >&2; exit 1; }
download() { curl -q --proto '=https' --proto-redir '=https' -fsSL "$@"; }

printf '%s\\n' "$downloading"
site='${SITE}'
releases='${releases}'
valid_tag() { [[ "$1" =~ ^v[A-Za-z0-9._-]+$ ]]; }
tag=$(download "$site/download/latest") && valid_tag "$tag" || fail "$download_error"
assets="$releases/download/$tag"
tmp=$(mktemp -d) || fail "$download_error"
trap 'rm -rf -- "$tmp"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
binary="$tmp/ForeverLinkSetup-macos"
download -o "$tmp/SHA256SUMS.txt" "$site/download/sha256sums?tag=$tag" ||
  download -o "$tmp/SHA256SUMS.txt" "$assets/SHA256SUMS.txt" || fail "$download_error"
download -o "$binary" "$site/download/mac?tag=$tag" ||
  download -o "$binary" "$assets/ForeverLinkSetup-macos" || fail "$download_error"
expected=$(awk '$2 == "ForeverLinkSetup-macos" { sum=$1; count++ } END { if (count != 1) exit 1; print sum }' "$tmp/SHA256SUMS.txt") || fail "$checksum_error"
actual=$(shasum -a 256 "$binary") || fail "$checksum_error"
[[ "$expected" =~ ^[0-9a-f]{64}$ && "$expected" == "\${actual%% *}" ]] || fail "$checksum_error"
chmod +x "$binary"
if [[ -r /dev/tty ]] && { exec 3</dev/tty; } 2>/dev/null; then
  "$binary" "$@" <&3 3<&-
else
  "$binary" "$@" </dev/null
fi
}
`

const redirect = (location, status, headers = {}) => new Response(null, {status, headers: {...security, ...headers, Location: location}})

function guidePath(acceptLanguage) {
  let preferred = 'en'
  let best = 0
  for (const entry of acceptLanguage.split(',')) {
    const [tag, weight] = entry.trim().split(';')
    const lang = tag.toLowerCase().split('-')[0]
    const quality = weight === undefined ? 1 : Number(weight.trim().match(/^q=([01](?:\.\d{0,3})?)$/i)?.[1])
    if ((lang === 'en' || lang === 'zh') && quality > best && quality <= 1) {
      preferred = lang
      best = quality
    }
  }
  return preferred === 'zh' ? '/zh/guide' : '/guide'
}

const sitemapAlternates = (en, zh) => [['en', en], ['zh-CN', zh], ['x-default', en]]
  .map(([lang, path]) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${SITE}${path}"/>`).join('')

export function siteError(request) {
  return respond(request, 'Service unavailable\n', 503, 'text/plain; charset=utf-8', {'Cache-Control': 'no-store'})
}

export async function handle(request, assets = {}) {
  const url = new URL(request.url)
  if (url.hostname.startsWith('www.') || (url.protocol === 'http:' && url.origin === SITE.replace('https', 'http'))) {
    return redirect(SITE + url.pathname + url.search, 301)
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return respond(request, 'Method not allowed\n', 405, 'text/plain; charset=utf-8', {Allow: 'GET, HEAD'})
  }
  let path = url.pathname
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1)
  if (path === '/index.html') path = '/'
  if (assets.files && (path.startsWith('/media/') || /^\/guide\/[a-z\d-]+\.webp$/.test(path))) {
    return media(request, assets.files, path, assets)
  }
  const update = /^\/updates\/(windows|mac)\/([0-9.]+)\.xml$/.exec(path)
  if (update) return updateFeed(request, assets.upstream || fetch, update[1], update[2])
  if (assets.notes && (path === '/changes' || path === '/zh/changes')) {
    return respond(request, changesPage(assets.notes, path === '/zh/changes'), 200, 'text/html; charset=utf-8', {'Cache-Control': 'public, max-age=300'})
  }
  if (path in html) {
    // Keep the home page independent of GitHub latency. A cold deployment defaults to the script.
    const guide = path === '/guide' || path === '/zh/guide'
    const known = (isHome(path) || guide) && (manifests.get(assets.upstream || fetch)?.manifests[0] ?? (await verifiedBefore(assets))[0])
    const app = Boolean(known?.assets?.[macApp])
    if (isHome(path)) {
      const source = url.searchParams.get('source') === 'armory' ? 'armory' : undefined
      return pageResponse(request, path, source, app)
    }
    if (path === DOWNLOAD_START.mac || path === '/zh' + DOWNLOAD_START.mac) {
      const [latest] = await manifestsFor(assets.upstream || fetch, assets)
      const tag = latest?.assets?.[macApp] && releaseTag.test(latest.tag) ? latest.tag : undefined
      return pageResponse(request, path, tag)
    }
    const macGuide = (path === '/guide' || path === '/zh/guide') && url.searchParams.get('os') === 'mac'
    return pageResponse(request, path, macGuide ? 'mac' : undefined, app)
  }
  if (path === '/hero.jpg' && assets.hero) {
    return respond(request, assets.hero, 200, 'image/jpeg', {'Cache-Control': 'public, max-age=86400'})
  }
  if (path === '/fonts/cinzel-decorative.woff2' && assets.display) {
    return respond(request, assets.display, 200, 'font/woff2', {'Cache-Control': 'public, max-age=31536000, immutable'})
  }
  if (path === '/fonts/cinzel.woff2' && assets.font) {
    return respond(request, assets.font, 200, 'font/woff2', {'Cache-Control': 'public, max-age=31536000, immutable'})
  }
  if (cloudPages.has(path)) return redirect(CLOUD + path, 302)
  // The in-game guide links here.
  if (path === '/go') {
    return redirect(SITE + guidePath(request.headers.get('Accept-Language') || ''), 302, {Vary: 'Accept-Language'})
  }
  if (path === '/download/latest' || Object.hasOwn(assetRoutes, path)) {
    return download(request, assets.upstream || fetch, path, url.searchParams.get('tag'), assets)
  }
  if (path === '/mac') return respond(request, macSetup, 200, 'text/plain; charset=utf-8', {'Cache-Control': 'no-store'})
  if (path === '/robots.txt') {
    // Search and AI answer engines are welcome: the site is public documentation.
    const bots = ['*', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Google-Extended', 'Applebot-Extended', 'Bytespider']
    return respond(request, bots.map(bot => `User-agent: ${bot}\nAllow: /\n`).join('\n') + `\nSitemap: ${SITE}/sitemap.xml\n`,
      200, 'text/plain; charset=utf-8', {'Cache-Control': 'public, max-age=3600'})
  }
  if (path === '/llms.txt' || path === '/llms-full.txt') {
    return respond(request, path === '/llms.txt' ? llms() : llmsFull(), 200, 'text/markdown; charset=utf-8', {'Cache-Control': 'public, max-age=3600'})
  }
  if (path === '/sitemap.xml') {
    // The Windows start pages refresh into the installer download and are noindex, so they stay out.
    const pairs = [['/', '/zh'], ['/guide', '/zh/guide'], ['/data', '/zh/data'], ['/changes', '/zh/changes'], [DOWNLOAD_START.mac, '/zh' + DOWNLOAD_START.mac],
      ...answerPages.map(({slug}) => [slug, '/zh' + slug]), ['/donate', '/zh/donate']]
    const urls = [...pairs.flatMap(([en, zh]) => {
      const alternates = sitemapAlternates(en, zh)
      return [[en, alternates], [zh, alternates]]
    }), ['/zh/privacy', '']]
      .map(([p, links]) => `<url><loc>${SITE}${p}</loc>${links}</url>`).join('')
    return respond(request, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls}</urlset>\n`,
      200, 'application/xml; charset=utf-8', {'Cache-Control': 'public, max-age=3600'})
  }
  return respond(request, `Not found. ForeverLink: ${SITE}/\n`, 404, 'text/plain; charset=utf-8')
}
