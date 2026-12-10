// Routes for wowforeverlink.com and www.wowforeverlink.com. A separate Worker from ForeverLink Cloud
// (mcp.wowforeverlink.com), so the MCP endpoint and OAuth never route through it.
// assets: {hero, font} as ArrayBuffers; worker.mjs supplies the bundled files, tests supply their own.
import {pages, llms, SITE, CLOUD, ICON_CDN} from './pages.mjs'
import {privacyZh} from './privacy-zh.mjs'

const html = {...pages, '/zh/privacy': privacyZh}
const rendered = new Map()
const render = path => {
  if (!rendered.has(path)) rendered.set(path, html[path]())
  return rendered.get(path)
}

// Paths that live on the Cloud host. The MCP and OAuth paths are not here on purpose.
const cloudPages = new Set(['/privacy', '/terms', '/support', '/icon.png', '/favicon.png', '/favicon.ico', '/apple-touch-icon.png'])

const security = {
  'Content-Security-Policy': `default-src 'none'; img-src 'self' ${CLOUD} ${ICON_CDN} https://glama.ai; font-src 'self'; media-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}

function respond(request, body, status, type, extra = {}) {
  return new Response(request.method === 'HEAD' ? null : body, {status, headers: {'Content-Type': type, ...security, ...extra}})
}

// Serves a static file with HTTP Range support. files.fetch is the Workers ASSETS binding (or a test stub).
export async function media(request, files, path) {
  const file = await files.fetch(new Request(new URL(path, SITE), {method: 'GET'}))
  if (!file.ok) return respond(request, 'Not found\n', 404, 'text/plain; charset=utf-8')
  const body = new Uint8Array(await file.arrayBuffer())
  const type = file.headers.get('Content-Type') || 'application/octet-stream'
  const base = {'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=604800'}
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') || '')
  if (!range || (!range[1] && !range[2])) return respond(request, body, 200, type, {...base, 'Content-Length': String(body.length)})
  let start = range[1] ? Number(range[1]) : Math.max(0, body.length - Number(range[2]))
  let end = range[1] && range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1
  if (start >= body.length || start > end) {
    return respond(request, null, 416, type, {...base, 'Content-Range': `bytes */${body.length}`})
  }
  return respond(request, body.subarray(start, end + 1), 206, type,
    {...base, 'Content-Range': `bytes ${start}-${end}/${body.length}`, 'Content-Length': String(end - start + 1)})
}

// Serve release downloads from this domain so players can reach them without direct GitHub access.
const RELEASES = 'https://github.com/hubeiqiao/foreverlink/releases'
export const HELPER = `${RELEASES}/latest/download/ForeverLinkSetup.exe`
const releaseCache = {cf: {cacheTtl: 3600, cacheEverything: true}}
const releaseHeaders = {'Cache-Control': 'public, max-age=3600'}
const releaseTag = /^v[A-Za-z0-9._-]+$/

async function fromRelease(upstream, url, options = releaseCache) {
  try {
    return await upstream(url, options)
  } catch {
    return null
  }
}

function wholeFile(file) {
  return file?.status === 200 && !file.headers.has('Content-Range')
}

function releaseFile(request, file, name, type) {
  return respond(request, file.body, 200, type, {
    ...releaseHeaders, 'Content-Disposition': `attachment; filename="${name}"`,
    ...(file.headers.get('Content-Length') ? {'Content-Length': file.headers.get('Content-Length')} : {}),
  })
}

async function helper(request, upstream) {
  const file = await fromRelease(upstream, HELPER)
  if (!wholeFile(file)) return unavailable(request)
  return releaseFile(request, file, 'ForeverLinkSetup.exe', 'application/vnd.microsoft.portable-executable')
}

function unavailable(request) {
  return respond(request, 'Release download unavailable\n', 502, 'text/plain; charset=utf-8', {'Cache-Control': 'no-store'})
}

async function latestTag(request, upstream) {
  const release = await fromRelease(upstream, `${RELEASES}/latest`, {...releaseCache, redirect: 'manual'})
  if (!release || release.status < 300 || release.status >= 400) return unavailable(request)
  const origin = new URL(RELEASES).origin
  const location = release.headers.get('Location') || ''
  const target = location.startsWith('/') ? origin + location : location
  const prefix = `${RELEASES}/tag/`
  const tag = target.startsWith(prefix) ? target.slice(prefix.length) : ''
  if (!releaseTag.test(tag)) return unavailable(request)
  return respond(request, `${tag}\n`, 200, 'text/plain; charset=utf-8', releaseHeaders)
}

async function taggedAsset(request, upstream, tag, name, type) {
  if (!releaseTag.test(tag || '')) return respond(request, 'A valid release tag is required\n', 400, 'text/plain; charset=utf-8')
  const file = await fromRelease(upstream, `${RELEASES}/download/${tag}/${name}`)
  if (!wholeFile(file)) return unavailable(request)
  return releaseFile(request, file, name, type)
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
releases='${RELEASES}'
valid_tag() { [[ "$1" =~ ^v[A-Za-z0-9._-]+$ ]]; }
if ! tag=$(download "$site/download/latest") || ! valid_tag "$tag"; then
  release=$(download -o /dev/null -w '%{url_effective}' "$releases/latest") || fail "$download_error"
  tag=\${release#"$releases/tag/"}
  valid_tag "$tag" || fail "$download_error"
fi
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

export function handle(request, assets = {}) {
  const url = new URL(request.url)
  if (url.hostname.startsWith('www.')) return Response.redirect(SITE + url.pathname + url.search, 301)
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return respond(request, 'Method not allowed\n', 405, 'text/plain; charset=utf-8', {Allow: 'GET, HEAD'})
  }
  let path = url.pathname
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1)
  if (path === '/index.html') path = '/'
  if (path.startsWith('/media/') && assets.files) return media(request, assets.files, path)
  if (path in html) return respond(request, render(path), 200, 'text/html; charset=utf-8', {'Cache-Control': 'public, max-age=300'})
  if (path === '/hero.jpg' && assets.hero) {
    return respond(request, assets.hero, 200, 'image/jpeg', {'Cache-Control': 'public, max-age=86400'})
  }
  if (path === '/fonts/cinzel-decorative.woff2' && assets.display) {
    return respond(request, assets.display, 200, 'font/woff2', {'Cache-Control': 'public, max-age=31536000, immutable'})
  }
  if (path === '/fonts/cinzel.woff2' && assets.font) {
    return respond(request, assets.font, 200, 'font/woff2', {'Cache-Control': 'public, max-age=31536000, immutable'})
  }
  if (cloudPages.has(path)) return Response.redirect(CLOUD + path, 302)
  // The in-game guide links here; it lands on the setup section in the player's language.
  if (path === '/go') {
    const zh = /^zh\b/i.test(request.headers.get('Accept-Language') || '')
    return Response.redirect(`${SITE}${zh ? '/zh' : '/'}#start`, 302)
  }
  if (path === '/download/windows') return helper(request, assets.upstream || fetch)
  if (path === '/download/latest') return latestTag(request, assets.upstream || fetch)
  if (path === '/download/mac') {
    return taggedAsset(request, assets.upstream || fetch, url.searchParams.get('tag'), 'ForeverLinkSetup-macos', 'application/octet-stream')
  }
  if (path === '/download/sha256sums') {
    return taggedAsset(request, assets.upstream || fetch, url.searchParams.get('tag'), 'SHA256SUMS.txt', 'text/plain; charset=utf-8')
  }
  if (path === '/mac') return respond(request, macSetup, 200, 'text/plain; charset=utf-8', {'Cache-Control': 'no-store'})
  if (path === '/robots.txt') {
    // Search and AI answer engines are welcome: the site is public documentation.
    const bots = ['*', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Google-Extended', 'Applebot-Extended', 'Bytespider']
    return respond(request, bots.map(bot => `User-agent: ${bot}\nAllow: /\n`).join('\n') + `\nSitemap: ${SITE}/sitemap.xml\n`,
      200, 'text/plain; charset=utf-8', {'Cache-Control': 'public, max-age=3600'})
  }
  if (path === '/llms.txt') return respond(request, llms(), 200, 'text/markdown; charset=utf-8', {'Cache-Control': 'public, max-age=3600'})
  if (path === '/sitemap.xml') {
    const alt = `<xhtml:link rel="alternate" hreflang="en" href="${SITE}/"/><xhtml:link rel="alternate" hreflang="zh-CN" href="${SITE}/zh"/><xhtml:link rel="alternate" hreflang="x-default" href="${SITE}/"/>`
    const urls = [['/', alt], ['/zh', alt], ['/zh/privacy', '']].map(([p, links]) => `<url><loc>${SITE}${p}</loc>${links}</url>`).join('')
    return respond(request, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls}</urlset>\n`,
      200, 'application/xml; charset=utf-8', {'Cache-Control': 'public, max-age=3600'})
  }
  return respond(request, `Not found. ForeverLink: ${SITE}/\n`, 404, 'text/plain; charset=utf-8')
}
