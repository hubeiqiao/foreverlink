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
  'Content-Security-Policy': `default-src 'none'; img-src 'self' ${CLOUD} ${ICON_CDN} https://glama.ai; font-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}

function respond(request, body, status, type, extra = {}) {
  return new Response(request.method === 'HEAD' ? null : body, {status, headers: {'Content-Type': type, ...security, ...extra}})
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
  if (path in html) return respond(request, render(path), 200, 'text/html; charset=utf-8', {'Cache-Control': 'public, max-age=300'})
  if (path === '/hero.jpg' && assets.hero) {
    return respond(request, assets.hero, 200, 'image/jpeg', {'Cache-Control': 'public, max-age=86400'})
  }
  if (path === '/fonts/cinzel.woff2' && assets.font) {
    return respond(request, assets.font, 200, 'font/woff2', {'Cache-Control': 'public, max-age=31536000, immutable'})
  }
  if (cloudPages.has(path)) return Response.redirect(CLOUD + path, 302)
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
