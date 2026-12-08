import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'

const pngs = {'/icon.png': 512, '/apple-touch-icon.png': 192, '/favicon.png': 48}

export async function checkIconRoutes(get) {
  for (const path of [...Object.keys(pngs), '/favicon.ico']) {
    const response = await get(path)
    assert.equal(response.status, 200, path)
    assert.equal(response.headers.get('Content-Type'), path in pngs ? 'image/png' : 'image/vnd.microsoft.icon', path)
    assert.match(response.headers.get('Cache-Control'), /public, max-age=[1-9]\d*/, path)
    const bytes = Buffer.from(await response.arrayBuffer())
    assert.deepEqual(bytes, await readFile(new URL('../public' + path, import.meta.url)), path)
    if (path in pngs) {
      assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', path)
      assert.equal(bytes.readUInt32BE(16), pngs[path], path)
      assert.equal(bytes.readUInt32BE(20), pngs[path], path)
    } else {
      assert.equal(bytes.subarray(0, 4).toString('hex'), '00000100', path)
    }
  }
}

export function checkServerIcons(serverInfo, origin) {
  assert.deepEqual(serverInfo.icons, Object.entries(pngs).map(([path, size]) => ({
    src: origin + path, mimeType: 'image/png', sizes: [`${size}x${size}`],
  })))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const origin = 'https://icons.example'
  const {default: worker} = await import('../server/worker.mjs')
  await checkIconRoutes(path => worker.fetch(new Request(origin + path), {}))
  console.log('Worker icon routes, file bytes, media types, and dimensions passed.')
}
