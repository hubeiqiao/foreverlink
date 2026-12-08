// Renders data-layer.html to the two committed PNGs.
// Usage: NODE_PATH=<dir with playwright>/node_modules node tools/readme-art/render-data-layer.cjs [outdir]
// Default outdir is docs/assets. Writes data-layer.png (1600 wide) and data-layer-social.png (1200x630).
// Both are captured at 2x and downscaled with sips (macOS) for crisp text.
const path = require("path");
const fs = require("fs");
const os = require("os");
const { execFileSync } = require("child_process");
const { chromium } = require("playwright");

(async () => {
  const out = path.resolve(process.argv[2] || path.join(__dirname, "../../docs/assets"));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "data-layer-"));
  const url = "file://" + path.join(__dirname, "data-layer.html");
  // Uses the installed Google Chrome so no browser download is needed.
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));

  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  await (await page.$(".frame")).screenshot({ path: path.join(tmp, "full.png") });

  await page.setViewportSize({ width: 1200, height: 630 });
  await page.goto(url + "#social");
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  await (await page.$(".social")).screenshot({ path: path.join(tmp, "social.png") });
  await browser.close();
  if (errors.length) throw new Error(errors.join("\n"));

  const down = (src, w, dst) => execFileSync("sips", ["--resampleWidth", String(w), path.join(tmp, src), "--out", path.join(out, dst)], { stdio: "ignore" });
  down("full.png", 1600, "data-layer.png");
  down("social.png", 1200, "data-layer-social.png");
  console.log("wrote", path.join(out, "data-layer.png"), "and data-layer-social.png");
})();
