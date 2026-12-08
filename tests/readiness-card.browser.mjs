import assert from 'node:assert/strict'
import {mkdir, readFile} from 'node:fs/promises'
import {realpathSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

const [, , cli, base = 'http://127.0.0.1:48765'] = process.argv
const {chromium} = await import(pathToFileURL(join(dirname(realpathSync(cli)), 'index.mjs')).href)
const folder = fileURLToPath(new URL('../web/screenshots/', import.meta.url))
const sampleSave = fileURLToPath(new URL('../web/sample/ForeverLink.lua', import.meta.url))
await mkdir(folder, {recursive: true})
const browser = await chromium.launch()

try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({viewport: {width, height: width === 1440 ? 980 : 844},
      isMobile: width === 390, hasTouch: width === 390})
    const errors = []
    const requests = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => requests.push(request.url()))
    await page.goto(base)
    const checkbox = page.getByRole('checkbox', {name: 'Hide name'})
    assert.equal(await checkbox.isChecked(), true)
    assert.equal(await page.getByRole('button', {name: 'Save image'}).isDisabled(), true)
    await page.getByRole('button', {name: 'Try with a sample Hunter'}).click()
    const card = page.getByRole('article', {name: 'Readiness results'})
    await card.getByText('Almost ready (3 fixes)', {exact: true}).waitFor()
    assert.match(await card.innerText(), /Name hidden · Level 60 Night Elf Hunter/)
    assert.match(await card.innerText(), /41\s*Reachable/)
    assert.match(await card.innerText(), /\+26 from catalogued gear/)
    assert.doesNotMatch(await page.locator('body').innerText(), /SampleHunter|realm/i)
    const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth)
    assert.equal(pageWidth, width, 'no horizontal scrolling')
    await page.screenshot({path: join(folder, `readiness-${width}.png`), fullPage: true})

    if (width === 1440) {
      const pending = page.waitForEvent('download')
      await page.getByRole('button', {name: 'Save image'}).click()
      const png = join(folder, 'readiness-export.png')
      await (await pending).saveAs(png)
      const bytes = await readFile(png)
      assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1080, 1350])

      await checkbox.uncheck()
      await card.getByText(/SampleHunter/).waitFor()
      await checkbox.check()
      assert.doesNotMatch(await card.innerText(), /SampleHunter/)
      await page.getByRole('combobox', {name: 'Raid'}).selectOption('Barrow Deeps')
      await card.getByText(/threshold unconfirmed/).waitFor()
      assert.doesNotMatch(await card.locator('.amulettag').innerText(), /Drakefire Amulet/)
      await page.getByRole('combobox', {name: 'Raid'}).selectOption('Hyjal Summit')
      assert.match(await card.innerText(), /Entrance attunement\s*Not required/)

      await page.locator('#file-input').setInputFiles([
        {name: 'ForeverLink.lua', mimeType: 'text/plain', buffer: await readFile(sampleSave)},
        {name: 'ForeverLink.lua', mimeType: 'text/plain', buffer: Buffer.from('ForeverLinkCharDB = {auctionLots = {}}')},
      ])
      await page.getByRole('status').filter({hasText: 'Character file read'}).waitFor()
      assert.equal(await checkbox.isChecked(), true)
      await page.locator('#file-input').setInputFiles({
        name: 'OtherAddon.lua', mimeType: 'text/plain', buffer: Buffer.from('OtherAddonDB = {}'),
      })
      await page.getByRole('alert').filter({hasText: 'Pick ForeverLink.lua'}).waitFor()
      assert.equal(await page.locator('details').getAttribute('open'), '')
      assert.equal(await page.getByText('Windows', {exact: true}).isVisible(), true)
      assert.equal(await page.getByText('macOS', {exact: true}).isVisible(), true)
      const contents = await readFile(sampleSave, 'utf8')
      const drop = await page.evaluateHandle(text => {
        const data = new DataTransfer()
        data.items.add(new File([text], 'ForeverLink.lua', {lastModified: 1796400000000}))
        return data
      }, contents)
      await page.locator('#drop-zone').dispatchEvent('drop', {dataTransfer: drop})
      await page.getByRole('status').filter({hasText: 'Account save loaded'}).waitFor()
      assert.equal(await page.getByRole('alert').isVisible(), false)
    }
    assert.deepEqual(errors, [])
    assert.ok(requests.every(url => new URL(url).origin === new URL(base).origin))
    await page.close()
  }
} finally {
  await browser.close()
}
console.log('readiness card browser checks passed at 1440px and 390px, including 1080×1350 PNG')
