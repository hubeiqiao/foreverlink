// Static homepage for wowforeverlink.com and www.wowforeverlink.com. A separate Worker from
// ForeverLink Cloud (mcp.wowforeverlink.com), so the MCP endpoint and OAuth never route through it.
import {pages, SITE, CLOUD} from './pages.mjs'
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
  'Content-Security-Policy': `default-src 'none'; img-src ${CLOUD} data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}

function respond(body, status, type, extra = {}) {
  return new Response(body, {status, headers: {'Content-Type': type, ...security, ...extra}})
}

export function handle(request) {
  const url = new URL(request.url)
  if (url.hostname.startsWith('www.')) return Response.redirect(SITE + url.pathname + url.search, 301)
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return respond('Method not allowed\n', 405, 'text/plain; charset=utf-8', {Allow: 'GET, HEAD'})
  }
  let path = url.pathname
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1)
  if (path === '/index.html') path = '/'
  if (path in html) {
    const body = request.method === 'HEAD' ? null : render(path)
    return respond(body, 200, 'text/html; charset=utf-8', {'Cache-Control': 'public, max-age=300'})
  }
  if (cloudPages.has(path)) return Response.redirect(CLOUD + path, 302)
  if (path === '/robots.txt') {
    return respond(`User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`, 200, 'text/plain; charset=utf-8', {'Cache-Control': 'public, max-age=3600'})
  }
  if (path === '/sitemap.xml') {
    const urls = ['/', '/zh', '/zh/privacy'].map(p => `<url><loc>${SITE}${p}</loc></url>`).join('')
    return respond(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`,
      200, 'application/xml; charset=utf-8', {'Cache-Control': 'public, max-age=3600'})
  }
  return respond(`Not found. ForeverLink: ${SITE}/\n`, 404, 'text/plain; charset=utf-8')
}

export default {fetch: handle}
