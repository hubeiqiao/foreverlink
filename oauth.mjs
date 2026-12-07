import { OAuthProvider } from '@cloudflare/workers-oauth-provider'
import snapshotWorker, { handleMcp } from './worker.mjs'
export { LiveState } from './live-do.mjs'

const readScope = 'mcp:read'
const chatgptRedirect = 'https://chatgpt.com/connector_platform_oauth_redirect'
const pageHeaders = (redirectOrigin) => ({
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': `default-src 'none'; form-action 'self' ${redirectOrigin}; frame-ancestors 'none'; base-uri 'none'`,
  'Referrer-Policy': 'same-origin',
})

async function ownerMatches(input, secret) {
  if (typeof input !== 'string' || typeof secret !== 'string' || secret.length < 32 || input.length > 256) return false
  const bytes = new TextEncoder()
  const [left, right] = await Promise.all([input, secret].map(value => crypto.subtle.digest('SHA-256', bytes.encode(value))))
  return crypto.subtle.timingSafeEqual(left, right)
}

function authorize(allowedRedirect, redirectOrigin) {
  return { async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname !== '/authorize') return new Response(null, {status: 404})
    if (request.method !== 'GET' && request.method !== 'POST') return new Response(null, {status: 405})
    const service = env.OAUTH_PROVIDER
    let flow
    try {
      flow = await service.parseAuthRequest(request)
    } catch {
      return new Response('Invalid authorization request', {status: 400})
    }
    if (flow.redirectUri !== allowedRedirect || flow.codeChallengeMethod !== 'S256' || !flow.codeChallenge || flow.responseType !== 'code') {
      return new Response('Invalid authorization parameters', {status: 400})
    }
    if (request.method === 'GET') {
      return new Response(`<!doctype html><meta name="viewport" content="width=device-width"><title>Forever private access</title>
        <h1>Connect your private Forever character</h1><p>This app will be able to read character and market data.</p>
        <form method="post"><label>Owner access key <input required type="password" name="owner" autocomplete="current-password" maxlength="256"></label>
        <button type="submit">Allow read access</button></form>`, {headers: pageHeaders(redirectOrigin)})
    }
    if (request.headers.get('Origin') !== url.origin) return new Response(null, {status: 403})
    let form
    try {
      form = await request.formData()
    } catch {
      return new Response(null, {status: 400})
    }
    if (!await ownerMatches(form.get('owner'), env.OWNER_TOKEN) || env.OWNER_TOKEN === env.WRITE_TOKEN || env.OWNER_TOKEN === env.READ_TOKEN) {
      return new Response('Access denied', {status: 403, headers: {'Cache-Control': 'no-store'}})
    }
    const {redirectTo} = await service.completeAuthorization({
      request: flow, userId: env.OAUTH_OWNER_ID || 'owner', metadata: {}, scope: [readScope], props: {},
    })
    return new Response(null, {status: 302, headers: {Location: redirectTo, 'Cache-Control': 'no-store'}})
  }}
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    if (url.origin !== env.OAUTH_ORIGIN) return new Response(null, {status: 404})
    if (url.pathname === '/snapshot' || url.pathname === '/live' || url.pathname === '/live/market' || url.pathname === '/questdb') return snapshotWorker.fetch(request, env)
    if (url.pathname === '/mcp' && env.READ_TOKEN?.length >= 32 && request.headers.get('Authorization') === 'Bearer ' + env.READ_TOKEN) {
      return snapshotWorker.fetch(request, env)
    }
    const redirectUri = env.CHATGPT_REDIRECT_URI || chatgptRedirect
    let redirect
    try { redirect = new URL(redirectUri) } catch { return new Response(null, {status: 503}) }
    if (redirect.protocol !== 'https:' || redirect.username || redirect.password || redirect.hash) {
      return new Response(null, {status: 503})
    }
    const provider = new OAuthProvider({
      apiRoute: '/mcp',
      apiHandler: {fetch: (req, bindings, context) => context.auth?.scope.includes(readScope)
        ? handleMcp(req, bindings)
        : new Response(null, {status: 403})},
      defaultHandler: authorize(redirectUri, redirect.origin),
      authorizeEndpoint: '/authorize',
      tokenEndpoint: '/token',
      clientRegistrationEndpoint: '/register',
      clientRegistrationCallback: ({clientMetadata}) => {
        const uris = clientMetadata.redirect_uris
        if (!Array.isArray(uris) || uris.length !== 1 || uris[0] !== redirectUri) return {code: 'invalid_redirect_uri'}
      },
      accessTokenTTL: 3600,
      refreshTokenTTL: 30 * 86400,
      clientRegistrationTTL: 365 * 86400,
      scopesSupported: [readScope],
      requiredScopes: [readScope],
      resourceMetadata: {
        resource: env.OAUTH_ORIGIN + '/mcp',
        authorization_servers: [env.OAUTH_ORIGIN],
        bearer_methods_supported: ['header'],
      },
    })
    return provider.fetch(request, env, ctx)
  }
}
