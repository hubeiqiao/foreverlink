// The Microsoft Store pictures in docs/store/screenshots: the real pages of the Store build with synthetic characters.
//   FOREVERLINK_PLAYWRIGHT=<path to playwright-core> node tools/store-screenshots.mjs
import {spawn} from 'node:child_process'
import {mkdirSync} from 'node:fs'
import {createRequire} from 'node:module'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'

const {chromium} = createRequire(import.meta.url)(process.env.FOREVERLINK_PLAYWRIGHT || 'playwright-core')
const root = fileURLToPath(new URL('..', import.meta.url)), out = root + 'docs/store/screenshots/'
const shots = [['1-home', 'healthy'], ['2-gear', 'healthy', 'gear'], ['3-gold', 'healthy', 'gold'],
  ['4-connect', 'no_ai'], ['5-addons', 'healthy', 'addons'], ['6-never-uploaded', 'healthy', 'private']]
const server = spawn(process.env.PYTHON || 'python3', [root + 'tools/preview-home.py', '--store', '--port', '47618'])
try {
  await once(server.stdout, 'data')
  const browser = await chromium.launch()
  // The Store wants at least 1366 x 768. Twice that stays sharp on large displays.
  const page = await browser.newPage({viewport: {width: 1366, height: 768}, deviceScaleFactor: 2, reducedMotion: 'reduce'})
  for (const lang of ['en', 'zh']) {
    mkdirSync(out + lang, {recursive: true})
    for (const [name, state, sheet] of shots) {
      await page.goto(`http://127.0.0.1:47618/show/${state}/${lang}`)
      if (sheet) await page.evaluate(id => document.querySelector(`[data-open="${id}"]`).click(), sheet)
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(1500)
      await page.screenshot({path: `${out}${lang}/${name}.png`})
    }
  }
  await browser.close()
} finally {
  server.kill()
}
