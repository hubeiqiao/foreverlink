# Addon testing

## Offline checks

Run from the repository root with LuaJIT on `PATH`.

```sh
luajit tests/addon_harness.lua addon/ForeverLink/ForeverLink.lua
python3 -m unittest tests.test_guide tests.test_copy
```

The Lua harnesses stub WoW APIs. `tests/hints_harness.lua` loads every file in the `.toc` order and plays the moments that show a chat hint. The guide tests check supported glyphs, all page and tab bodies, copy boxes, and the `/flk guide` fallback. The fit check assumes a 512 px body at 14 px with 1.55 line spacing. Bodies get three lines with a copy box and four without one. Pages that grow the frame get what their own height allows.

To see what `/flk copy` would show from saved data, run `luajit tests/copy_render.lua <account SavedVariables/ForeverLink.lua> [<character SavedVariables/ForeverLink.lua>] [zh|en]`. It prints locally and sends nothing. Saved data doesn't list group members, so check quest lines for other players' names before you share that output.

New addon data must reach Cloud through [already installed helpers](OLD-HELPERS.md) without rerunning setup.
Exercise every new field in the Lua harness and run `node tests/check-old-helpers.mjs` to verify the released uploaders.

## In-game release checks

- For any `.toc` change, quit WoW completely and reopen it. `/reload` uses the file list already loaded by the client.
- Test a fresh `WTF` with a new test player and no SavedVariables. Also install over an older addon with WoW open, quit and reopen the game, then check that the guide loads and existing settings are available.
- Run both scenarios in `zhCN` and `enUS` on Mac and Windows. Enable Lua errors with `/console scriptErrors 1` or use BugSack.
- With the client installed, wipe on a boss, kill a raid boss, and close the auction house after posting. Each shows at most one chat line, after combat, and the line names the boss or the raid. Nothing appears in the first half minute inside an instance, or while the raid fights on after you died. Click its link, copy the question and paste it outside the game. Then click an item link and another addon's link to check they still work.
- Outside China, zone into a raid with a full group and run `/flk`: it must say `combat log: true`. On a China realm it must stay `false`.
- Before release, screenshot every guide page and tab in game. Check the text and glyphs, spacing above the copy box, and the displayed keyboard shortcuts.
