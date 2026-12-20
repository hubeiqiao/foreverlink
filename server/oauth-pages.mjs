// Choose the highest-ranked supported browser language. Header order breaks ties.
export function language(req) {
  const preferences = (req.headers.get('Accept-Language') ?? '').slice(0, 512).split(',')
    .map(value => value.trim().match(/^(en|zh)(?:-[a-z0-9]{1,8})*(?:\s*;\s*q=(0(?:\.\d{1,3})?|1(?:\.0{1,3})?))?$/i))
    .filter(match => match && Number(match[2] ?? 1) > 0)
    .sort((left, right) => Number(right[2] ?? 1) - Number(left[2] ?? 1))
  return preferences[0]?.[1].toLowerCase() ?? 'en'
}

export const escapeHtml = text => text.replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[ch])

export async function styleHash(css) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(css))
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
}

const returnStyles = `
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 1rem/1.5 system-ui, sans-serif;
    background: #100e0b; color: #f3ecdf; text-align: center; }
  main { padding: 1.5rem; }
  h1 { font-size: 1.3rem; }
  a { display: inline-block; padding: .75rem; color: #e7c27c; text-underline-offset: .2em; }
`

// Chrome applies the form's CSP to every HTTP redirect, including the client's own next hop.
// End the POST here. A fresh navigation and a manual fallback use the same validated callback.
export async function continuePage(lang, provider, callback, headers) {
  const zh = lang === 'zh'
  const locale = zh ? 'zh-CN' : 'en'
  const name = escapeHtml(provider)
  const title = zh ? `正在返回 ${name}` : `Returning to ${name}`
  const href = escapeHtml(callback.href)
  return new Response(`<!doctype html><html lang="${locale}"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="refresh" content="0;url=${href}">
<title>${title}</title><style>${returnStyles}</style>
<main><h1>${title}</h1><a href="${href}" rel="noreferrer">${zh ? '继续前往' : 'Continue to'} ${name}</a></main></html>`,
  {headers: {...headers, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Language': locale, Vary: 'Accept-Language', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': `default-src 'none'; style-src 'sha256-${await styleHash(returnStyles)}'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`}})
}
