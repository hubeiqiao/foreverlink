#!/usr/bin/env node
// Builds the OpenAI plugin ZIP at dist/foreverlink-plugin-<version>.zip from plugins/foreverlink and the public icons.
import {spawnSync} from 'node:child_process'
import {copyFile, mkdir, mkdtemp, readFile, rm} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const project = fileURLToPath(new URL('..', import.meta.url))
const source = resolve(project, 'plugins/foreverlink')
const manifest = JSON.parse(await readFile(join(source, 'plugin.json'), 'utf8'))
JSON.parse(await readFile(join(source, 'mcp.json'), 'utf8'))
const {logo, composerIcon} = manifest.extensions['com.openai'].interface
const icons = new Map([[logo, 'public/icon.png'], [composerIcon, 'public/apple-touch-icon.png']])

const dist = resolve(project, 'dist')
await mkdir(dist, {recursive: true})
const stage = await mkdtemp(join(dist, 'plugin-'))
try {
  await mkdir(join(stage, 'assets'))
  for (const file of ['plugin.json', 'mcp.json']) await copyFile(join(source, file), join(stage, file))
  for (const [target, from] of icons) {
    if (!/^\.\/assets\/[\w.-]+\.png$/.test(target)) throw new Error('Icons must live in ./assets/: ' + target)
    await copyFile(resolve(project, from), join(stage, target))
  }
  const zip = join(dist, `foreverlink-plugin-${manifest.version}.zip`)
  await rm(zip, {force: true})
  const result = spawnSync('zip', ['-X', '-q', '-r', zip, 'plugin.json', 'mcp.json', 'assets'], {cwd: stage, stdio: 'inherit'})
  if (result.status !== 0) throw new Error('zip failed. Install the zip command and retry.')
  console.log(zip)
} finally {
  await rm(stage, {recursive: true, force: true})
}
