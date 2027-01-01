import assert from 'node:assert/strict'
import {test} from 'node:test'
import {generateKeyPairSync, createHash, createPublicKey, verify} from 'node:crypto'
import {handle} from '../site/router.mjs'
import {appcast} from '../site/appcast.mjs'
import {withheldTags} from '../server/helper-offer.mjs'
import * as build from '../tools/helper-release.mjs'
import {readFileSync} from 'node:fs'

const {publicKey, privateKey} = generateKeyPairSync('ed25519')
const secret = privateKey.export({format: 'der', type: 'pkcs8'}).toString('base64')
const key = publicKey.export({format: 'der', type: 'spki'}).subarray(-32).toString('base64')
const exe = 'ForeverLinkSetup.exe', dmg = 'ForeverLink-macos.dmg'
const bytes = Object.fromEntries([exe, dmg, 'ForeverLinkSetup-macos', 'SHA256SUMS.txt', 'ForeverLink-plugin.zip', 'ForeverLink-1.4.1.zip'].map(n => [n, Buffer.from('fixture ' + n)]))
const markdown = '## 1.4.0\n\n- Gold & bags <b>sync</b> after `/reload`.\n- 输入 `/reload` 后会同步。\n'
const digest = b => createHash('sha256').update(b).digest('hex')
const fixture = (mutate = () => {}, withMac = true) => {
  const files = {...bytes}
  if (!withMac) delete files[dmg]
  const doc = build.releaseManifest('v1.4.1', '1.4.0', files, secret, key, markdown)
  const assets = Object.entries(doc.assets).map(([name, a]) => ({name, state: 'uploaded', size: a.size, digest: 'sha256:' + a.sha256}))
  const release = {tag_name: doc.tag, immutable: true, draft: false, prerelease: false, assets}
  mutate(release, doc)
  const body = JSON.stringify(doc)
  assets.push({name: 'helper-manifest.json', size: Buffer.byteLength(body), state: 'uploaded', digest: 'sha256:' + digest(body)})
  return async url => String(url).endsWith('helper-manifest.json') ? new Response(body) : Response.json([release])
}
const page = async (path, upstream) => (await handle(new Request('https://wowforeverlink.com' + path), {upstream})).text()
const feed = (upstream, os = 'windows', current = '1.3.0') => page('/updates/' + os + '/' + current + '.xml', upstream)

test('no secret produces no update metadata and a mismatched key stops signing', () => {
  assert.equal(build.releaseManifest('v1.4.1', '1.4.0', bytes, '', '').updates, undefined)
  assert.throws(() => build.releaseManifest('v1.4.1', '1.4.0', bytes, secret, 'other'))
})
test('a reused helper advertises its own version and valid Ed25519 signatures over the files and feed', async () => {
  for (const [os, name] of [['windows', exe], ['mac', dmg]]) {
    const xml = await feed(fixture(), os)
    assert.ok(xml.includes('/download/v1.4.1/' + name))
    // Markup of the notes arrives as text, and its list as HTML.
    const text = '&lt;li&gt;Gold &amp;amp; bags &amp;lt;b&amp;gt;sync&amp;lt;/b&amp;gt; after /reload.&lt;/li&gt;'
    assert.ok(xml.includes(text))
    if (os === 'mac') {
      assert.match(xml, /<description xml:lang="en">[^<]*sync[^<]*<\/description><description xml:lang="zh-Hans">[^<]*同步[^<]*<\/description>/)
    } else assert.match(xml, /<description>[^<]*sync[^<]*同步[^<]*<\/description>/)
    assert.match(xml, /<sparkle:version>1\.4\.0<\/sparkle:version>/)
    const sig = Buffer.from(xml.match(/sparkle:edSignature="([^"]+)"/)[1], 'base64')
    assert.ok(verify(null, bytes[name], publicKey, sig))
    assert.ok(!verify(null, Buffer.from('changed'), publicKey, sig))
    const [body, trailer] = xml.split('<!-- sparkle-signatures:\n')
    assert.ok(verify(null, Buffer.from(body), publicKey, Buffer.from(trailer.match(/edSignature: (.+)/)[1], 'base64')))
    assert.ok(trailer.includes('length: ' + Buffer.byteLength(body)))
  }
})
test('the feed of a published release keeps its signed bytes', () => {
  // v0.4.86 as published, with its own public key. One changed byte would end updates for everyone who is offered it.
  const doc = JSON.parse(readFileSync(new URL('fixtures/helper-manifest-v0.4.86.json', import.meta.url)))
  const raw = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(doc.updates.publicKey, 'base64')])
  const published = createPublicKey({key: raw, format: 'der', type: 'spki'})
  for (const os of ['windows', 'mac']) assert.ok(verify(null, Buffer.from(appcast(doc, os)), published, Buffer.from(doc.updates.feeds[os], 'base64')), os)
})
test('a helper without notes in both languages cannot be released', () => {
  for (const notes of ['', '## 1.4.0\n\n- Only English.\n', '## 1.4.0\n\n- One.\n- Two.\n- 一。\n', '## 1.4.1\n\n- One.\n- 一。\n',
    '## 1.4.0\n\n- ' + 'a'.repeat(401) + '\n- 一。\n']) {
    assert.throws(() => build.releaseManifest('v1.4.1', '1.4.0', bytes, secret, key, notes), /needs "## 1\.4\.0"/)
  }
  const long = '## 1.4.0\n\n' + ('- ' + 'a'.repeat(300) + '\n- 一。\n').repeat(12)
  assert.throws(() => build.releaseManifest('v1.4.1', '1.4.0', bytes, secret, key, long), /too long/)
})
test('reject missing, stale, downgraded, incomplete and modified releases without stale fallback', async () => {
  for (const mutate of [r => { r.immutable = false }, r => { r.draft = true }, r => { r.prerelease = true },
    r => r.assets.pop(), r => { r.assets[0].digest = '' }, r => { r.assets[2].state = 'new' },
    (_, doc) => { delete doc.updates }, (_, doc) => { doc.assets[exe].edSignature = 'bad' },
    (_, doc) => { doc.updates.helper = '9.4.0' },
    (_, doc) => { doc.updates.notes = {en: ['x']} }, (_, doc) => { doc.updates.notes.zh[0] = 'changed' }]) assert.doesNotMatch(await feed(fixture(mutate)), /<item>/)
  for (const v of ['1.4.0', '1.10.0', 'invalid']) assert.doesNotMatch(await feed(fixture(), 'windows', v), /<item>/)
  assert.doesNotMatch(await feed(fixture(undefined, false), 'mac'), /<item>/)
  let online = true
  const good = fixture(), upstream = url => online ? good(url) : Promise.reject(Error())
  assert.match(await feed(upstream), /<item>/)
  online = false
  assert.doesNotMatch(await feed(upstream), /<item>/)
})
test('the script remains reachable from both languages without a disk image', async () => {
  const upstream = async () => new Response(null, {status: 503})
  for (const prefix of ['', '/zh']) {
    const fallback = prefix + '/download/mac/script'
    assert.ok((await page(prefix + '/download/mac/start', upstream)).includes('href="' + fallback + '"'))
    assert.match(await page(fallback, upstream), /curl -fsSL https:\/\/wowforeverlink.com\/mac \| bash/)
    for (const p of ['/', '/guide?os=mac', '/data']) {
      const html = await page(prefix + (p === '/' && prefix ? '' : p), upstream)
      // The guide gives the install itself. The other pages link to it.
      assert.ok(html.includes(p.startsWith('/guide') ? 'curl -fsSL https://wowforeverlink.com/mac | bash' : prefix + '/download/mac/start'), prefix + p)
      assert.doesNotMatch(html, /Open <strong>ForeverLink-macos|打开 <strong>ForeverLink-macos/)
    }
    assert.match(await page(prefix + '/guide?os=mac', upstream), /<strong>ForeverLink<\/strong>.*<strong>ForeverLink Pairing<\/strong>/)
  }
})
test('release inputs include the home assets and signing is scoped to releases', () => {
  for (const name of ['site/assets/hero.jpg', 'site/assets/cinzel.woff2', 'site/assets/gkai00mp.ttf', 'site/assets/ARPHICPL.TXT', 'site/public/logos/', 'public/icon.png']) assert.ok(build.INPUTS.includes(name))
  const workflow = readFileSync('.github/workflows/helper.yml', 'utf8')
  assert.ok(workflow.includes('test ! -e dist/ForeverLink-macos-unsigned.dmg'))
  assert.match(workflow, /secrets.FOREVERLINK_UPDATE_PRIVATE_KEY/)
  assert.match(workflow, /needs.build-macos.outputs.image == 'true'/)
})

test('a withheld release is not offered to Windows, and a download takes the one before it', async () => {
  const docs = ['v1.4.1', 'v1.4.0'].map(tag => build.releaseManifest(tag, '1.4.0', bytes, secret, key, markdown))
  const listing = docs.map(doc => ({tag_name: doc.tag, immutable: true, draft: false, prerelease: false, assets: [
    ...Object.entries(doc.assets).map(([name, a]) => ({name, state: 'uploaded', size: a.size, digest: 'sha256:' + a.sha256})),
    {name: 'helper-manifest.json', size: Buffer.byteLength(JSON.stringify(doc)), state: 'uploaded', digest: 'sha256:' + digest(JSON.stringify(doc))}]}))
  const asked = []
  const upstream = async url => {
    const path = new URL(url).pathname
    if (path.endsWith('/releases')) return Response.json(listing)
    const [tag, name] = path.split('/').slice(-2)
    if (name === 'helper-manifest.json') return new Response(JSON.stringify(docs.find(doc => doc.tag === tag)))
    asked.push(tag + ' ' + name)
    return new Response(bytes[name], {headers: {'Content-Length': String(bytes[name].length)}})
  }
  withheldTags.windows.push('v1.4.1')
  try {
    assert.doesNotMatch(await feed(upstream), /<item>/)
    assert.match(await feed(upstream, 'mac'), /<item>/)
    await page('/download/windows', upstream)
    await page('/download/mac', upstream)
    assert.deepEqual(asked, ['v1.4.0 ' + exe, 'v1.4.1 ForeverLinkSetup-macos'])
  } finally { withheldTags.windows.pop() }
})
