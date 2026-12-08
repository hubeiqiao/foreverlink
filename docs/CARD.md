# ForeverLink raid readiness card

Serve the static `web/` directory over HTTP. No build, backend, AI, or account is required. Drag in the account-level ForeverLink save, use the file picker, or try the synthetic Hunter. The optional character-level file is recognized. It stores supplementary addon records such as auction lots and recipes. This card uses the owner-matched raid captures in the account file.

```sh
python3 -m http.server 48765 --bind 127.0.0.1 --directory web
```

Open `http://127.0.0.1:48765`. The browser reads the save into memory and never transmits it. The sample is served from the same site. Name hiding defaults to on for each new save and applies to the 1080×1350 PNG as well as the page.

## Readiness

- The raid entry profiles mirror `data/forever_content.json`. Level and the Drakefire Amulet in bags are checked for Onyxia. Barrow Deeps and Hyjal Summit have no entrance attunement. The Barrow Deeps gate after boss five is listed with its unconfirmed reputation threshold.
- The checks under `web/shared/readiness-checks.mjs` are used by the static card and the MCP raid and equipment tools. The card treats a missing level or unknown/missing required item as a blocker. It counts moving a known amulet into bags, repairing gear below 50%, restocking empty ammo, summoning or feeding a Hunter pet, and enchanting equipped gear as fixes when observed. Fire resistance has no verified readiness target in the registry.
- Fire resistance begins at the captured effective stat. Each slot takes its best known eligible swap, subtracting the replaced item's known contribution. The estimate retains the captured baseline and leaves occupied slots alone when their contribution cannot be determined. The cloak enchant is a separate optional increase, applied once. Bag and bank captures record item IDs and counts, so the estimate uses their catalogued base stats. Set bonuses, random suffixes, uncatalogued pieces, and changes in buffs are outside the projection.
- The bundled resistance list includes [Drakefire Amulet](https://www.forever-xp.com/items/16309/), [Ward of the Elements](https://foreverdb.net/item/12065-ward-of-the-elements), [Emberscale Cape](https://www.foreverwiki.net/w/Emberscale_Cape/), and [Wildfire Cape](https://foreverdb.net/item/12905-wildfire-cape). The [Greater Fire Resistance enchant](https://wowforever.ninja/professions/enchanting/25081-enchant-cloak-greater-fire-resistance/) adds 15 fire resistance.
- File age comes from the account file's last-modified time. Open the bank and visit a repair merchant before `/reload` to refresh those event-driven captures. A saved repair quote reflects the last observed merchant quote.

## Verify locally

Generate the sample from the addon harness, then run the parser, model, shared tool, and browser checks.

```sh
export PATH=/opt/homebrew/opt/node@22/bin:$PATH
luajit tests/addon_harness.lua addon/ForeverLink/ForeverLink.lua readiness-card > web/sample/ForeverLink.lua
node check.mjs
node tests/check-readiness-card.mjs
npx --yes playwright@1.57.0 install chromium
npm exec --yes --package=playwright@1.57.0 -c 'node tests/readiness-card.browser.mjs "$(command -v playwright)"'
```

The browser test uses the local HTTP server above and writes the two page screenshots and the downloaded PNG under `web/screenshots/`.

## Cloudflare Pages

Use a clean checkout so the locally generated screenshots are absent from the upload directory.

```sh
wrangler pages deploy web --project-name foreverlink-card
```
