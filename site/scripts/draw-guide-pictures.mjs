#!/usr/bin/env node
// Redraw the website pictures that phones show large: download, ChatGPT and the sample answer.
// Needs macOS fonts, Chrome and playwright-core:
//   node site/scripts/draw-guide-pictures.mjs
// Raise PICTURE_VERSIONS in site/guide.mjs after a redraw, because browsers cache pictures for 30 days.
import {readFileSync, writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'

const root = new URL('../../', import.meta.url)
const {chromium} = createRequire(import.meta.url)(process.env.FOREVERLINK_PLAYWRIGHT || 'playwright-core')
const png = path => `data:image/png;base64,${readFileSync(new URL(path, root)).toString('base64')}`
const chain = png('public/icon.png')
const chatgptPath = readFileSync(new URL('site/pages.mjs', root), 'utf8').match(/chatgpt: svgLogo\('([^']+)'/)[1]

// Drawn on a 1024 x 512 page and saved at twice that size.
const css = `* { box-sizing: border-box; margin: 0; }
body { position: relative; width: 1024px; height: 512px; overflow: hidden; background: #16120f; color: #fff;
  font: 500 34px/1.35 -apple-system, "PingFang SC", sans-serif; -webkit-font-smoothing: antialiased; }
.panel { position: absolute; background: #202020; border: 2px solid #3c3c3c; border-radius: 22px; }
.glow { border: 5px solid #ffcf45; box-shadow: 0 0 24px #ffcf4588; }`

const download = {
  en: ['Download ForeverLinkSetup.exe', 'Windows · Free · Open source', 'Done'],
  zh: ['下载 ForeverLinkSetup.exe', 'Windows · 免费 · 开源', '完成'],
}
const ask = {
  en: ['ChatGPT', '<b>@ForeverLink</b> Which character can you see? Which gear has no enchant?',
    'read-only', 'updated 10 seconds ago', 'No enchant: gloves and boots.'],
  zh: ['ChatGPT', '<b>@ForeverLink</b> 你能看到我的哪个角色？<br>哪几件装备没附魔？',
    '只读', '10 秒前更新', '有两件装备没附魔：手套和靴子。'],
}
const listing = `<style>
  .panel { inset: 14px; display: flex; flex-direction: column; justify-content: space-between; padding: 24px 30px 30px; }
  .path { display: flex; align-items: center; gap: 14px; font-weight: 600; color: #ddd; }
  .path svg { width: 38px; }
  .path i { color: #888; font-style: normal; }
  .app { display: flex; align-items: center; gap: 22px; font-size: 58px; font-weight: 700; }
  .app img { width: 92px; }
  .app span { margin-left: auto; padding: 14px 40px; border-radius: 60px; background: #2f7bf6; font-size: 46px; line-height: 1.2; }
  .samples { display: grid; justify-items: center; gap: 12px; padding: 18px; border-radius: 18px; background: linear-gradient(100deg, #a8c3f5, #90a7ee 50%, #cbb8ef); }
  .samples p { padding: 5px 26px; border-radius: 40px; background: #f5f7ff; color: #222; font-size: 35px; line-height: 1.35; }
  .samples b { color: #2545b8; font-weight: 600; }
  </style><div class="panel"><p class="path"><svg viewBox="0 0 24 24"><path fill="#fff" d="${chatgptPath}"/></svg>ChatGPT <i>›</i> Plugins</p>
  <p class="app"><img src="${chain}">ForeverLink<span class="glow">Connect</span></p>
  <div class="samples">${['What can I craft to make gold?', 'How did I do in my last boss fight?', 'Am I ready for Onyxia’s Lair?']
    .map(q => `<p><b>ForeverLink</b> ${q}</p>`).join('')}</div></div>`

const pictures = {
  // The listing is in English for everyone, so both languages show the same page.
  chatgpt: () => listing,
  // The page crops this one to the panel (see .crop-ask).
  ask: lang => {
    const [app, question, mode, updated, answer] = ask[lang]
    const who = lang === 'zh' ? '你的角色' : 'Your character'
    return `<style>
    .panel { left: 92px; top: 70px; width: 840px; height: 372px; padding: 22px 30px; font-size: 32px; }
    .app { color: #c8c8c8; font-size: 28px; font-weight: 600; }
    .question { margin: 10px 0 14px 40px; padding: 12px 22px; border-radius: 22px; background: #303030; }
    .question b { color: #a4d2ff; font-weight: 600; }
    .linked { display: inline-block; margin-bottom: 10px; padding: 2px 18px; border: 2px solid #8b6d35; border-radius: 40px; background: #3a2f1c; color: #ffdf8f; font-size: 28px; }
    .who { color: #ffdf8f; font-weight: 700; }
    </style><div class="panel"><p class="app">${app}</p><p class="question">${question}</p>
    <p class="linked">✓ ForeverLink · ${mode}</p><p><span class="who">${who}</span> · ${updated}</p><p>${answer}</p></div>`
  },
  // The home page crops this one to the wordmark and button (see .scene-download).
  download: lang => {
    const [button, terms, done] = download[lang]
    return `<style>
    .page, .file { position: absolute; background: #fff; color: #1a1a1a; border-radius: 12px; overflow: hidden; }
    .page { left: 52px; top: 24px; width: 920px; height: 352px; text-align: center; }
    .bar { display: flex; align-items: center; gap: 32px; height: 44px; padding: 0 18px 0 16px; background: #f0f0f0; border-bottom: 1px solid #ddd; color: #555; font-size: 22px; }
    .bar span { flex: 1; height: 38px; padding-left: 18px; border: 1px solid #ddd; border-radius: 20px; background: #fff; color: #333; font-size: 20px; line-height: 36px; text-align: left; }
    .page > img { display: block; width: 64px; margin: 30px auto 0; }
    .name { position: absolute; top: 152px; width: 100%; font: 700 34px/48px Georgia, serif; }
    .get { position: absolute; top: 216px; left: 50%; translate: -50%; padding: 0 34px; border-radius: 14px; background: linear-gradient(#e6c070, #cf9c4c); font-size: 26px; font-weight: 600; line-height: 66px; white-space: nowrap; }
    .terms { position: absolute; top: 304px; width: 100%; color: #888; font-size: 20px; }
    .file { left: 552px; top: 392px; width: 420px; height: 92px; padding: 14px 0 0 84px; font-size: 22px; font-weight: 600; line-height: 32px; }
    .file img { position: absolute; left: 22px; top: 24px; width: 44px; }
    .file small { display: block; color: #1c8a2c; font-size: 20px; font-weight: 500; }
    </style><div class="page"><p class="bar"><span>wowforeverlink.com/go</span>— ▫ ✕</p><img src="${chain}">
    <p class="name">ForeverLink</p><p class="get glow">⬇ ${button}</p><p class="terms">${terms}</p></div>
    <div class="file"><img src="${chain}">ForeverLinkSetup.exe<small>${done}</small></div>`
  },
}

const browser = await chromium.launch({channel: 'chrome'})
try {
  const page = await browser.newPage({viewport: {width: 1024, height: 512}, deviceScaleFactor: 2})
  const encoder = await browser.newPage()
  for (const [id, draw] of Object.entries(pictures)) for (const lang of ['en', 'zh']) {
    await page.setContent(`<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>${css}</style>${draw(lang)}`)
    await page.evaluate(() => Promise.all([...document.images].map(image => image.decode())))
    const overflow = await page.evaluate(() => [...document.querySelectorAll('.panel, .page, .file')]
      .some(box => box.scrollHeight > box.clientHeight || box.scrollWidth > box.clientWidth))
    if (overflow) throw new Error(`${id}-${lang}: text does not fit`)
    const webp = await encoder.evaluate(async src => {
      const image = new Image()
      image.src = src
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), {width: image.width, height: image.height})
      canvas.getContext('2d').drawImage(image, 0, 0)
      return canvas.toDataURL('image/webp', .88).split(',')[1]
    }, `data:image/png;base64,${(await page.screenshot()).toString('base64')}`)
    writeFileSync(new URL(`site/public/guide/${id}-${lang}.webp`, root), Buffer.from(webp, 'base64'))
  }
} finally {
  await browser.close()
}
