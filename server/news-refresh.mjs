import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {parseArgs} from 'node:util'
import {newsRegion, refreshNews} from './forever-news.mjs'

const {values} = parseArgs({options: {'state-dir': {type: 'string'}, region: {type: 'string'}}})
if (!values['state-dir']) throw Error('--state-dir is required')
const folder = resolve(values['state-dir'])
const region = newsRegion(values.region)
const path = join(folder, `forever-news-${region}.json`)
const temporary = path + '.tmp'
await mkdir(folder, {recursive: true, mode: 0o700})
let state
try {
  state = JSON.parse(await readFile(path, 'utf8'))
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}
try {
  await refreshNews({region, state, save: async (cache) => {
    await writeFile(temporary, JSON.stringify(cache), {mode: 0o600})
    await rename(temporary, path)
  }})
} finally {
  await rm(temporary, {force: true})
}
