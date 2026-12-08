// Renders the README diagrams to PNG.
// Usage: FOREVERLINK_ICONS=<dir of Wowhead 56x56 icon JPGs> NODE_PATH=<dir with playwright>/node_modules \
//          node tools/readme-art/render.cjs [outdir]
// Default outdir is docs/assets. Writes:
//   how-it-works.png (1600 wide) and how-it-works@2x.png (3200 wide)
//   data-layer.png (1600 wide), data-layer@2x.png (3200 wide) and data-layer-social.png (1200x630)
// Pages are captured at 2x; icons stay nearest-neighbour. The 1x files are downscaled with sips (macOS).
// The icons are Blizzard art and are not committed: point FOREVERLINK_ICONS at a local copy.
// The cover (demo-cover.jpg, demo-cover@2x.jpg) needs FOREVERLINK_CAPTURES: a directory holding the real
// ChatGPT capture raid-thread.png from the launch film. Without it the cover is skipped.
// Brand marks are optional: FOREVERLINK_LOGOS (default $FOREVERLINK_ICONS/logos) with <slug>.svg files.
const path = require("path");
const fs = require("fs");
const os = require("os");
const { pathToFileURL } = require("url");
const { execFileSync } = require("child_process");
const { chromium } = require("playwright");

const icons = process.env.FOREVERLINK_ICONS;
if (!icons || !fs.existsSync(path.join(icons, "inv_misc_bag_08.jpg")))
  throw new Error("Set FOREVERLINK_ICONS to a directory with the Wowhead icon JPGs (e.g. inv_misc_bag_08.jpg).");

(async () => {
  const out = path.resolve(process.argv[2] || path.join(__dirname, "../../docs/assets"));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "readme-art-"));
  let q = "?icons=" + encodeURIComponent(pathToFileURL(path.resolve(icons)).href);
  // Optional brand marks (Simple Icons SVGs named <slug>.svg). Missing marks fall back to text only.
  const logos = process.env.FOREVERLINK_LOGOS || path.join(icons, "logos");
  if (fs.existsSync(logos)) {
    const have = fs.readdirSync(logos).filter(f => f.endsWith(".svg")).map(f => f.slice(0, -4));
    q += "&logos=" + encodeURIComponent(pathToFileURL(path.resolve(logos)).href) + "&have=" + have.join(",");
  }
  const page_ = name => pathToFileURL(path.join(__dirname, name)).href + q;
  // Uses the installed Google Chrome so no browser download is needed.
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("requestfailed", r => errors.push("failed: " + r.url()));

  const shoot = async (url, sel, file) => {
    await page.goto(url, { waitUntil: "networkidle" });
    if (url.includes("#")) await page.reload({ waitUntil: "networkidle" });  // a hash change alone does not rerun the page script
    await page.evaluate(() => document.fonts.ready);
    const broken = await page.$$eval("img", imgs => imgs.filter(i => !i.complete || !i.naturalWidth).map(i => i.src));
    if (broken.length) errors.push("images: " + broken.join(", "));
    await (await page.$(sel)).screenshot({ path: path.join(tmp, file) });
  };

  await shoot(page_("how-it-works.html"), ".frame", "how.png");
  await shoot(page_("data-layer.html"), ".frame", "data.png");
  const caps = process.env.FOREVERLINK_CAPTURES;
  if (caps) await shoot(page_("cover.html") + "&captures=" + encodeURIComponent(pathToFileURL(path.resolve(caps)).href), ".cover", "cover.png");
  else console.warn("FOREVERLINK_CAPTURES not set: skipping the cover");
  await page.setViewportSize({ width: 1200, height: 630 });
  await shoot(page_("data-layer.html") + "#social", ".social", "social.png");
  await browser.close();
  if (errors.length) throw new Error(errors.join("\n"));

  const down = (src, w, dst) => execFileSync("sips", ["--resampleWidth", String(w), path.join(tmp, src), "--out", path.join(out, dst)], { stdio: "ignore" });
  fs.copyFileSync(path.join(tmp, "how.png"), path.join(out, "how-it-works@2x.png"));
  fs.copyFileSync(path.join(tmp, "data.png"), path.join(out, "data-layer@2x.png"));
  down("how.png", 1600, "how-it-works.png");
  down("data.png", 1600, "data-layer.png");
  down("social.png", 1200, "data-layer-social.png");
  if (caps) {
    const jpg = (src, w, dst) => execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "88", ...(w ? ["--resampleWidth", String(w)] : []), path.join(tmp, src), "--out", path.join(out, dst)], { stdio: "ignore" });
    jpg("cover.png", 0, "demo-cover@2x.jpg");
    jpg("cover.png", 1600, "demo-cover.jpg");
  }
  console.log("wrote how-it-works, data-layer" + (caps ? ", demo-cover" : "") + " images to", out);
})();
