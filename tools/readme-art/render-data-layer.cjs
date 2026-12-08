// Renders data-layer.html to PNG at 2x.
// Usage: NODE_PATH=<dir with playwright>/node_modules node tools/readme-art/render-data-layer.cjs <outdir>
// Writes data-layer-full.png (2400 px wide), data-layer-social-2x.png (2400x1260).
// Downscale with: sips --resampleWidth 1600 / sips --resampleWidth 1200.
const path = require("path");
const { chromium } = require("playwright");

(async () => {
  const out = process.argv[2] || ".";
  const url = "file://" + path.join(__dirname, "data-layer.html");
  // Uses the installed Google Chrome so no browser download is needed.
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2 });

  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  const frame = await page.$(".frame");
  await frame.screenshot({ path: path.join(out, "data-layer-full.png") });

  await page.setViewportSize({ width: 1200, height: 630 });
  await page.goto(url + "#social");
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(out, "data-layer-social-2x.png"), clip: { x: 0, y: 0, width: 1200, height: 630 } });

  await browser.close();
})();
