#!/usr/bin/env node
// Builds dist/ForeverLink-plugin.zip from integrations/plugin: one archive that ChatGPT reads through its root
// Agent Plugins manifest (plugin.json, mcp.json) and Claude reads through .claude-plugin/plugin.json and .mcp.json.
// The archive is byte-for-byte reproducible: sorted entries, fixed timestamps, LF line endings.
import {mkdir, readdir, readFile, writeFile} from 'node:fs/promises'
import {join, relative, resolve, sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {crc32, deflateRawSync} from 'node:zlib'

export const project = fileURLToPath(new URL('..', import.meta.url))
export const source = resolve(project, 'integrations/plugin')
export const output = resolve(project, 'dist/ForeverLink-plugin.zip')
// Icons named by the ChatGPT interface block, copied from the site's public icons.
export const icons = {'assets/foreverlink-logo.png': 'public/icon.png', 'assets/foreverlink-icon.png': 'public/apple-touch-icon.png'}
const text = /\.(?:md|json)$/
// The plugin version is the addon's, read from the toc at build time so the two never drift.
const manifests = new Set(['plugin.json', '.claude-plugin/plugin.json'])
export async function addonVersion() {
  const toc = await readFile(resolve(project, 'addon/ForeverLink/ForeverLink.toc'), 'utf8')
  const version = toc.match(/^## Version:[ \t]*(\d+\.\d+\.\d+)[ \t]*\r?$/m)?.[1]
  if (!version) throw new Error('addon/ForeverLink/ForeverLink.toc has no semantic ## Version line.')
  return version
}
const stamp = (text, version) => {
  const {name, version: _, ...rest} = JSON.parse(text)
  return JSON.stringify({name, version, ...rest}, null, 2) + '\n'
}

async function walk(dir) {
  const out = []
  for (const entry of await readdir(dir, {withFileTypes: true})) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...await walk(path))
    else if (entry.isFile() && entry.name !== '.DS_Store') out.push(path)
  }
  return out
}

export async function pluginFiles() {
  const files = new Map(), version = await addonVersion()
  for (const path of await walk(source)) {
    const name = relative(source, path).split(sep).join('/')
    const bytes = await readFile(path)
    const content = text.test(name) ? bytes.toString('utf8').replace(/\r\n/g, '\n') : bytes
    files.set(name, manifests.has(name) ? Buffer.from(stamp(content, version)) : Buffer.from(content))
  }
  for (const [name, from] of Object.entries(icons)) files.set(name, await readFile(resolve(project, from)))
  files.set('LICENSE', Buffer.from((await readFile(resolve(project, 'LICENSE'), 'utf8')).replace(/\r\n/g, '\n')))
  return new Map([...files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
}

// Minimal ZIP writer: deflated regular files, no directory entries or extra fields, DOS time 1980-01-01 00:00.
export function zip(files) {
  const locals = [], centrals = []
  let offset = 0
  for (const [name, data] of files) {
    const path = Buffer.from(name, 'utf8')
    const packed = deflateRawSync(data, {level: 9})
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(8, 8); local.writeUInt16LE(0, 10); local.writeUInt16LE(0x21, 12)
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(path.length, 26); local.writeUInt16LE(0, 28)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(0x031e, 4); central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10); central.writeUInt16LE(0, 12); central.writeUInt16LE(0x21, 14)
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(path.length, 28); central.writeUInt32LE((0o100644 << 16) >>> 0, 38); central.writeUInt32LE(offset, 42)
    locals.push(local, path, packed)
    centrals.push(central, path)
    offset += local.length + path.length + packed.length
  }
  const directory = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.size, 8); end.writeUInt16LE(files.size, 10)
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, directory, end])
}

export async function build(target = output) {
  const archive = zip(await pluginFiles())
  await mkdir(resolve(target, '..'), {recursive: true})
  await writeFile(target, archive)
  return target
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(relative(process.cwd(), await build(process.argv[2] ? resolve(process.argv[2]) : output)))
}
