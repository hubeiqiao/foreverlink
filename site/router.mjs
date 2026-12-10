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

// Serves the Windows helper from this domain, so players in China are not sent to GitHub downloads.
export const HELPER = 'https://github.com/hubeiqiao/foreverlink/releases/latest/download/ForeverLinkSetup.exe'
async function helper(request, upstream) {
  let file
  try {
    file = await upstream(HELPER, {cf: {cacheTtl: 3600, cacheEverything: true}})
  } catch {
    file = null
  }
  if (!file || !file.ok) return Response.redirect(`${SITE}/go`, 302)
  return new Response(request.method === 'HEAD' ? null : file.body, {status: 200, headers: {
    'Content-Type': 'application/vnd.microsoft.portable-executable',
    'Content-Disposition': 'attachment; filename="ForeverLinkSetup.exe"',
    'Cache-Control': 'public, max-age=3600', ...security,
    ...(file.headers.get('Content-Length') ? {'Content-Length': file.headers.get('Content-Length')} : {}),
  }})
}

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
