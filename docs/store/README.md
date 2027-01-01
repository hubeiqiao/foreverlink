# Microsoft Store submission drafts

Drafts for the owner to check and enter in Partner Center. Nothing here has been submitted. Policy numbers refer to [Microsoft Store Policies 7.20](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies), in effect since October 22, 2026, read on January 1, 2027.

| Part | File |
| --- | --- |
| Store listing | [English](listing-en.md), [简体中文](listing-zh-CN.md) |
| runFullTrust and notes for the reviewer | [certification.md](certification.md) |
| Privacy, age rating, declarations | [privacy-and-age.md](privacy-and-age.md) |
| The package | [installer/build-store.ps1](../../installer/build-store.ps1) |

`node tests/check-store-listing.mjs` checks the length limits and our wording rules.

## Why the search terms name no product

Policy 10.1.3 allows seven terms and no titles of products that are not ours. ChatGPT, Claude and World of Warcraft therefore appear in the description, where they say what the app needs and works with, and not in the search terms.

## Pictures

| Picture | Size | Needed | State |
| --- | --- | --- | --- |
| Desktop screenshots, PNG | 1366 × 768 or larger, up to 50 MB and 10 per language | 1 per language, 4 or more advised | 6 per language, 2732 × 1536 |
| App tile icon, PNG | 300 × 300 | Strongly advised | [app-tile-300.png](app-tile-300.png) |
| Package icons | 50, 44 and 150 | Yes | Made by `build-store.ps1` |
| Super hero art, PNG, no text or app screens | 1920 × 1080 or 3840 × 2160 | No | Not made |
| Poster and box art | 720 × 1080, 1080 × 1080 | Games and Xbox only | Not needed |
| Trailer, MP4 or MOV, with a 1920 × 1080 thumbnail | 1920 × 1080 | No | Our films are vertical |

The screenshots show the pages of the Store build with synthetic characters. They are 30 MB, so Git does not hold them. Make them again with:

```sh
FOREVERLINK_PLAYWRIGHT=<path to playwright-core> node tools/store-screenshots.mjs
```

They appear in `docs/store/screenshots/en` and `zh`. The captions are in the listings.
