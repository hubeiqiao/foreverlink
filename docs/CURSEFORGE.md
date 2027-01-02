# CurseForge release

CurseForge ships only the in-game addon (`addon/ForeverLink`). The desktop app and the Cloudflare Worker are installed from this repository.

## One-time setup (maintainer)

1. On CurseForge, create a World of Warcraft addon project named **ForeverLink** and set its game version to WoW Forever. Paste the description below.
2. Copy the numeric project ID into `addon/ForeverLink/ForeverLink.toc` as `## X-Curse-Project-ID: <id>`.
3. Create an API token at <https://authors.curseforge.com/account/api-tokens> and save it as the GitHub Actions secret `CF_API_KEY`.

## Releasing

1. Update `## Version:` in `ForeverLink.toc` and add a section with that version to [RELEASE-NOTES.md](RELEASE-NOTES.md). The GitHub release shows that section. So do the update window and [wowforeverlink.com/changes](https://wowforeverlink.com/changes), so write each line in English with its Chinese line below it. The update window shows the first three notes about the app itself (not "Addon:" or "Cloud:"; start a note for one system with "On Windows," or "On a Mac," and the other system leaves it out) in place of the list of what gets synced. If the version sends a new kind of data, the first note must say so. Deploy the site before you tag the release: an older site cannot show the notes and offers no update. Set `data/helper-release.json` to the same version only if the desktop app changed. `node tools/helper-release.mjs plan` tells you (it needs `GITHUB_REPOSITORY=hubeiqiao/foreverlink`). Otherwise leave it, and the release carries the published desktop app files.
2. Push a tag such as `v0.4.2`. The `Release addon` workflow checks the addon, packages it with [BigWigs packager](https://github.com/BigWigsMods/packager), attaches the zip to a GitHub release and uploads it to CurseForge when `CF_API_KEY` and the project ID are set.

`.pkgmeta` moves `addon/ForeverLink` to the package root and excludes the desktop app, Worker sources and development files. The `## Interface: 16001` line tags the file for WoW Forever.

## Project description

> **Ask ChatGPT or Claude about your WoW Forever character.**
>
> "Am I ready for Onyxia's Lair, Hyjal Summit and Barrow Deeps?" "Which quests can I turn in?" "What should I craft this week?" ForeverLink lets ChatGPT, Claude and other AI assistants answer from your real gear, bags, bank, quests, professions and your own auction scans. Asked about Onyxia, it found 0 → 41 fire resistance on the author's Hunter, 26 of it from items already in the bags and bank.
>
> It reads the rest of your character too: stats, buffs, both talent specs, skills, spellbook, action bars, reputation, currencies, Legacy reward tiers, titles, mounts, pets, toys, completed quests, flight points and raid lockouts.
>
> It also reads the game's own Statistics tab: boss kills, deaths, gold earned and more. The game keeps these totals for your character, so they include what you did before installing ForeverLink. Ask "How many times have I killed General Drakkisath?" The tab usually counts only one or two bosses per dungeon.
>
> From addon 0.4.67 it keeps a record of your play as well: XP and gold by hour and place, and loot by creature. Ask "How long until my next level?" or "Where did my gold come from this week?" The record starts when you install that version.
>
> If you use RestedXP Guides (optional), your assistant also sees the guide step you are on.
>
> **This addon alone does nothing visible.** Addons can't go online, so it is the in-game half: it records your own character to the game's log and SavedVariables. The free, open-source ForeverLink desktop app on your computer reads those files and gives your assistant nine read-only tools and a feedback tool. Use ForeverLink Cloud (`https://mcp.wowforeverlink.com/mcp`), or host everything yourself: in your own Cloudflare account, where the free plan is enough, or only on your computer. The app installs the addon too, and its home page shows your characters, when each kind of data last reached the cloud and which AI apps are connected. Website and setup: https://wowforeverlink.com
>
> **Using ChatGPT?** Open [ForeverLink in the plugin directory](https://chatgpt.com/plugins/plugin_asdk_app_6b19c25d84688191a7457cb7cdf257aa) and select **Connect**. Plugin access depends on your ChatGPT plan and region.
>
> To see the answers before installing, add `https://demo.wowforeverlink.com/mcp` as a custom connector. It serves a synthetic sample Hunter.
>
> Type `/flk` in game to check that it's recording.
>
> Never reads memory, never automates play, never searches the auction house on its own, keeps other players only for your own group's boss fights. Free and open source, built with AI coding tools. We pay the basic running costs of the hosted service. If ForeverLink helps you, you can donate at https://wowforeverlink.com/donate. Donating unlocks nothing: every feature is free for everyone. Unofficial fan project, not affiliated with Blizzard Entertainment.
