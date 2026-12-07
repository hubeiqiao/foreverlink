# CurseForge release

CurseForge ships only the in-game addon (`addon/ForeverLink`). The companion and the Cloudflare Worker are installed from this repository.

## One-time setup (maintainer)

1. On CurseForge, create a World of Warcraft addon project named **ForeverLink** and set its game version to WoW Forever. Paste the description below.
2. Copy the numeric project ID into `addon/ForeverLink/ForeverLink.toc` as `## X-Curse-Project-ID: <id>`.
3. Create an API token at <https://authors.curseforge.com/account/api-tokens> and save it as the GitHub Actions secret `CF_API_KEY`.

## Releasing

1. Update `## Version:` in `ForeverLink.toc`.
2. Push a tag such as `v0.4.2`. The `Release addon` workflow checks the addon, packages it with [BigWigs packager](https://github.com/BigWigsMods/packager), attaches the zip to a GitHub release and uploads it to CurseForge when `CF_API_KEY` and the project ID are set.

`.pkgmeta` moves `addon/ForeverLink` to the package root and leaves everything else out. The `## Interface: 16001` line tags the file for WoW Forever.

## Project description

> **ForeverLink** gives your AI assistant (ChatGPT, Claude and other MCP clients) an accurate picture of your own WoW Forever character: gear and enchants, bags and bank, quests, professions, dungeon progress and the auction prices you scanned yourself.
>
> This addon is the in-game half. It records your own character's state to the game's log and SavedVariables files. A small companion app on your computer reads those files and serves them to your assistant, locally or through your own Cloudflare Worker. Setup: https://github.com/hubeiqiao/foreverlink
>
> The addon never automates play, never searches the auction house on its own and filters out other players' information. Unofficial fan project, not affiliated with Blizzard Entertainment.
