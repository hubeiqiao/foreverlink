import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'

// The submitting document's form-action applies through every HTTP redirect. Model a
// client that forwards to a different origin after receiving the registered callback.
export async function checkFormReturn(form, response, issuer, redirect, lang = 'en') {
  const policy = form.headers.get('Content-Security-Policy')
  const sources = policy.match(/(?:^|;\s*)form-action ([^;]+)/)?.[1].split(/\s+/)
  const {protocol} = new URL(redirect)
  const web = protocol === 'https:' || protocol === 'http:'
  assert.match(policy, /frame-ancestors 'none'/)
  assert.ok(sources?.includes("'self'"), 'the form can post to its own issuer')
  if (web && response.status >= 300 && response.status < 400) {
    const first = new URL(response.headers.get('Location'), issuer)
    for (const hop of [first, new URL('https://next.fixture.example/complete')]) {
      const source = hop.origin === 'null' ? hop.protocol : hop.origin
      assert.ok(hop.origin === issuer || sources.includes(source),
        `form-action blocks ${source} in the POST redirect chain for ${redirect}`)
    }
    assert.fail('an external callback can redirect again, so the POST must end at the issuer')
  }
  let target
  if (web) {
    assert.deepEqual(sources, ["'self'"])
    target = await continuation(response, lang)
  } else {
    assert.equal(response.status, 302, `preserve the user's click for ${protocol}`)
    assert.deepEqual(sources, ["'self'", protocol])
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer')
    assert.equal(await response.text(), '')
    target = new URL(response.headers.get('Location'))
  }
  assert.equal(target.href.split('?')[0], redirect)
  assert.equal(target.searchParams.get('iss'), issuer)
  return target
}

export async function continuation(response, lang) {
  assert.equal(response.status, 200, 'the form POST ends on a continuation page')
  assert.equal(response.headers.get('Location'), null)
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer')
  assert.match(response.headers.get('Content-Type'), /^text\/html/)
  const policy = response.headers.get('Content-Security-Policy')
  for (const directive of ['default-src', 'form-action', 'frame-ancestors', 'base-uri']) {
    assert.ok(policy.split(';').some(part => part.trim() === directive + " 'none'"), directive)
  }
  const html = await response.text()
  const css = html.match(/<style>([\s\S]+?)<\/style>/)?.[1]
  assert.ok(css && policy.includes(`style-src 'sha256-${createHash('sha256').update(css).digest('base64')}'`))
  const refresh = html.match(/<meta http-equiv="refresh" content="0;url=([^"]+)">/)?.[1]
  assert.ok(refresh && !/[<>'"]|&(?!amp;)/.test(refresh), 'escaped refresh target')
  assert.ok(!/<(?:script|form)\b/i.test(html))
  const fallback = html.match(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/)
  assert.ok(fallback && fallback[1] === refresh, 'the manual link uses the same callback')
  if (lang) {
    assert.equal(response.headers.get('Content-Language'), lang)
    assert.match(response.headers.get('Vary'), /Accept-Language/i)
    assert.ok(html.includes(`<html lang="${lang}">`))
    assert.match(fallback[2], lang === 'zh-CN' ? /^继续/ : /^Continue/)
  }
  return new URL(refresh.replaceAll('&amp;', '&'))
}
