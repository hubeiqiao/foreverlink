# Addon compatibility with installed helpers

The upload protocol floor (H_min) is **v0.4.2**, the earliest public `v0.4.*` tag. Its root-level
`live.py:747–777` sends version 1 live and market documents by bearer-authenticated PUT to
`/live` and `/live/market`. **v0.4.4** is the first packaged Cloud mode (`companion/live.py:784`).
The two earlier tags support a configured Worker origin and token but have no Cloud setup UI.
Cloud accepts the original workers.dev origin (`server/deploy.mjs`), checks the token and request
(`cloud/worker.mjs`), and calls `normalizeUpload` from `cloud/account.mjs`. The live gate in
`server/worker.mjs` checks document version 1, generation and character shape. The heartbeat's
helper version drives Cloud pacing and update hints. It is never an authorization or quota exemption.

## Desktop release handoff for maintainers

The helper version comes from `data/helper-release.json`. The bundled addon uses its own TOC version. Addon-only releases reuse the original helper binaries, checksums and attestations. Changes to the catalog count as helper changes. Development builds tolerate a missing catalog while a tagged build and the signing tool reject it. Only an explicit player action opens the update window.

Keep the **onefile** build. On a local Apple silicon comparison of the same universal2 analysis with Tk, onefile occupied 21 MiB as one executable. An experimental PyInstaller COLLECT build occupied 59 MiB across 458 regular files. These Mac disk sizes give no evidence about Windows startup time or antivirus behavior. Onefile extracts its runtime on launch. Onedir avoids extraction but would require a new installer, a transactional directory upgrade and a different Windows shutdown/removal path. See [PyInstaller operating modes](https://pyinstaller.org/en/stable/operating-mode.html). Windows still builds the pinned bootloader from source, uses the windowed subsystem with UPX off and retains the Defender release gate. There is no Windows certificate.

The internal Windows task name stays **Forever MCP Companion**. Its registration identifies ForeverLink. The installed Windows Script Host removal launcher waits for the interactive helper to exit successfully before deleting the executable, HKCU entry and launcher. The legacy unattended uninstall action removes startup and the shortcut, preserving settings. The macOS job keeps `local.forever-mcp.companion` and is associated with `com.wowforeverlink.ForeverLink`. Its executable must remain **inside** the installed signed bundle. Matching owner settings are migrated before the old launch job is replaced. Original source folders and game saves are never recursively uninstalled.

### Update paths and recovery

Use the original computer and user account. Quit WoW Forever. On a helper without **Update**, open the [Windows installer](https://wowforeverlink.com/download/windows/start) or [Mac install page](https://wowforeverlink.com/download/mac/start) once. Keep the selected game and account. In later keyed builds open **ForeverLink** (formerly **ForeverLink Pairing**) and choose **Update**. Review the version and notes, then approve installation. On Windows confirm **Update** in setup and choose **Open ForeverLink**. Mac relaunches the app. If the updater cannot open, use the same download page. The addon has a separate version and remains available through the installer, CurseForge, Wago and WoWInterface.

在原来的电脑上用原来的用户登录，完全退出《魔兽世界：无限》。旧版没有「更新」按钮时，先用一次 [Windows 安装程序](https://wowforeverlink.com/zh/download/windows/start)或 [Mac 安装页](https://wowforeverlink.com/zh/download/mac/start)，保留原来的游戏目录和账号。以后打开桌面上的 **ForeverLink**（旧版叫 **ForeverLink Pairing**），点击「更新」，看过版本和说明后确认安装。Windows 在安装程序中点击「更新」，完成后选「打开 ForeverLink」。Mac 会重新打开客户端。若更新窗口无法打开，按下载页提示操作。插件版本独立，也可通过安装程序、CurseForge、Wago 或 WoWInterface 更新。

For every row, check the same account, AI approvals, linked computers, settings and history before and after. No re-enrollment, account deletion or change of game is part of an upgrade. Tests use synthetic settings, a connection marker and local history. Server-held approvals and computer links require a linked test account for device acceptance. The historical harness runs the actual tagged Python installers with a simulated Windows desktop, process list and scheduler. It does not run the shipped EXEs.

| Starting state | Expected result and check |
|---|---|
| Windows 0.4.51 | Download setup once. Replay the tagged installer, fail task registration, retry and compare settings and history in `test_upgrade_public_installer_tags`. |
| Windows 0.4.72 | Same first download and interrupted-upgrade replay using its own task XML and payload. |
| Windows 0.4.78 | Same first download and interrupted-upgrade replay using its own task XML and payload. |
| Windows 0.4.81 | Same first download and replay. Also exercise the published installer on Windows before release. |
| Installed as administrator | Try the regular user first. Repair only on the explicit access prompt under the same account. Check ACLs and an editable task on Windows in `tests/test_installer.py`. |
| Old scheduled task | Recover the matching configuration from its XML, replace the same task and start it once. Test a failed registration in `tests/test_windows.py`. |
| Helper running | Stop the old task and the owned process before the swap. A locked file leaves the old program in place. Check the single running group after sign-in. |
| Original Pairing shortcut | Replace a receipted link only after setup succeeds. Check `test_shortcut_migrates_only_the_receipted_link`. |
| Renamed shortcut | Preserve the custom name and stable target. A receipt with no matching standard link prevents a duplicate. |
| Deleted shortcut | Respect the deletion when the receipt remains. Without a receipt a missing link is indistinguishable from a fresh install. |
| Blank old shortcut | Leave an unrecognized file alone and create the working new link. These three cases use `tests/test_updater.py`. |
| WoW running | Windows update mode asks the player to quit and retry. Sparkle changes only the app and helper payload. Manual setup still gives the existing restart steps. |
| Newer CurseForge addon | Keep the newer TOC and files. Check the newer-addon fixture in `tests/test_installer.py`. |
| Linked addon | Skip an individually linked addon during a helper upgrade. Never replace its target. Unsafe parent links still stop setup. Check `tests/test_wow_links.py` and the installer link fixtures. |
| Multiple games | Prefer the configured game. Confirm the folder in setup. Never silently switch to a different game on failure. |
| Source install | Use the download page. Reuse the matching owned job configuration. Keep the original source tree and history in place. |
| Mac script to app | Open the verified app and choose Update. Check migration of the shortcut and job to the executable inside the app. |
| Mac app to script | Use the script page. Replace the managed desktop link with the script launcher and point the job back at the standalone helper. Keep the user’s app. |
| Interrupted or failed setup | Inject interruption and scheduler failure. Restore the old executable, payload and launcher, restart the previous job and retry. This exercises handled failures, not power loss or a forced process kill. |
| Never upgraded | Keep using the existing helper. No mandatory check, changed upload protocol or new AI approval. See the compatibility replays below. |

### Native updater choice

Checked stable upstream releases and source on 2026-12-31. Download sizes include different platform and tooling contents. They are not measures of antivirus reputation or incremental installer size.

| Project, licence and release date (UTC) | Size and maintenance | Effect on this helper |
|---|---|---|
| [WinSparkle 0.9.4](https://github.com/vslavik/winsparkle/releases/tag/v0.9.4), MIT, 2026-07-21 | 27,366,440-byte SDK ZIP, 2,886,144-byte x64 DLL. The 0.9 series added EdDSA and maintained the release notes view. | Chosen for Windows. [Manual checks](https://github.com/vslavik/winsparkle/blob/v0.9.4/src/dll_api.cpp) run in a visible process launched by the same onefile EXE. [Verified downloads](https://github.com/vslavik/winsparkle/blob/v0.9.4/src/updatedownloader.cpp) go to the existing installer. The task and installed EXE path stay stable. The extracted DLL and changed EXE still require Defender testing. |
| [Sparkle 2.11.2](https://github.com/sparkle-project/Sparkle/releases/tag/2.11.2), MIT plus bundled notices, 2026-12-30 | 16,377,848-byte archive, about 3 MiB for the framework on the test Mac. This patch hardened installation and signing checks. | Chosen for the Developer ID app on macOS 12+. Add the framework, its XPC services and an interactive driver inside the app. [Signed feeds and pre-extraction verification](https://sparkle-project.org/documentation/customization/) precede native app replacement. Re-sign nested code, notarize and verify Gatekeeper. The standalone script stays independent. |
| [Velopack 1.2.161](https://github.com/velopack/velopack/releases/tag/1.2.161), MIT, 2026-09-29 | Active cross-platform packaging releases. Python ZIP 22,322,634 bytes, CLI package 146,884,263 bytes. | Its [locator](https://github.com/velopack/velopack/blob/1.2.161/src/lib-rust/src/locator.rs) expects an updater, manifest, current app and packages. This would replace the existing Windows layout, require startup and shortcut migration, and add executables for security review. |
| [tufup 0.10.0](https://pypi.org/project/tufup/0.10.0/), MIT, 2025-10-04 | 38,545-byte wheel before dependencies. Longer gap since its last stable release. | The [client](https://github.com/dennisvang/tufup/blob/main/src/tufup/client.py) stages archives and uses TUF metadata with expiry and roles. We would own the visible consent UI, safe file replacement and recovery, including review of replacement scripts by antivirus. |

The chosen build downloads only the official HTTPS archives, checks the exact SHA-256 pins in `installer/update_dependencies.py` before extraction and ships upstream licence text with each binary. Windows includes COPYING and COPYING.expat. Mac includes Sparkle-LICENSE. Neither library runs an automatic check at helper startup. The user opens the window before any feed request. There is no system profile submission, silent installation or antivirus exception. An Ed25519 signature does not confer Windows publisher reputation.

### Reviewer setup for signed updates

* In a trusted offline key manager create a dedicated **Ed25519** signing pair. Keep an encrypted recovery copy with the release owner. Export the private key as unencrypted PKCS#8 DER encoded once in standard Base64 on one line. In GitHub **Settings → Secrets and variables → Actions → Secrets → New repository secret**, enter **FOREVERLINK_UPDATE_PRIVATE_KEY**. Never paste it into a command, a variable, a workflow file or a log. Remove temporary exports securely.
* In **Variables → New repository variable**, set **FOREVERLINK_UPDATE_PUBLIC_KEY** to the matching raw 32-byte public key in standard Base64, including the final equals sign. Do not use a PEM, SSH or SPKI wrapper. Supply this same public value in the Mac signing environment. Only the public value belongs in the builds. A mismatch stops signing. Retain the same pair for subsequent releases. Changing trust requires a manual installer migration.
* Leave both unset to ship without in-place updates. Fresh builds omit the driver, the manifest omits update entries and the home page uses the download path. Addon-only releases reuse the exact old binary and its embedded trust settings. Change configuration with a new helper build. Never retrofit a key into an immutable artifact.
* On a release tag CI verifies build provenance and computes checksums before signing the exact installer and optional verified DMG plus each XML feed. The secret is read only by the manifest step. Review the immutable release for every asset and digest, then check with the previous keyed helper. The website requires a fresh release listing, matching immutable manifest and complete assets. An absent signature, outage, same version or lower version yields no offer. The client checks the download against its embedded public key. On Mac, Sparkle replaces the signed bundle, then the normal installer code refreshes the payload and restarts the job on relaunch without changing game files.

### Mac signing and delivery

CI builds and tests the app locally and retains **ForeverLinkSetup-macos** for the existing download script. Never publish an unsigned image. Without a verified DMG, the home page, guide and Mac install page offer the script. Build a signed image on a Mac using the exact clean release commit, the pinned universal2 Python, an installed Developer ID Application identity and an existing notarytool keychain profile. The release operator runs `tools/sign-macos.sh` with the full identity including Team ID as the first argument and the profile name as the second. The script rebuilds to sign embedded binaries before archival, signs the app with hardened runtime, notarizes and staples the app, then signs, notarizes, staples and verifies the disk image. This CPython build needs neither JIT nor relaxed library validation. [PyInstaller signing](https://pyinstaller.org/en/stable/feature-notes.html#macos-binary-code-signing)

Before tagging a new helper, stage **dist/ForeverLink-macos.dmg** at an HTTPS location accessible to the runner. Configure the repository variables **FOREVERLINK_DMG_URL**, **FOREVERLINK_DMG_SHA256** (lowercase digest printed by the signing tool) and **FOREVERLINK_APPLE_TEAM**. No signing credentials go to CI. The Mac job checks the digest, both Developer ID signatures and Team IDs, both stapled tickets, Gatekeeper, universal slices, bundle ID, helper version and exact source revision. Leave both image URL and digest empty to release without a DMG. Partial or mismatched inputs stop the release. Only the verified **ForeverLink-macos-signed** artifact enters attestation, checksums and the release manifest. Addon-only tags reuse the verified DMG when present and check it against the original commit. They omit it when the original release has none.

## Cloud upload compatibility through 0.4.46

The desktop helper has its own UTC clock and byte counter. In the frozen
[`v0.4.44` uploader](https://github.com/hubeiqiao/foreverlink/blob/v0.4.44/companion/live.py#L1096-L1148),
only a successful HTTP 204 increments the counter, by the length after gzip. This covers
`/live`, `/live/market` and `/live/combat`. A changed selection of history items can resend
the entire market even when the scan is unchanged. At 6 MiB the ordinary HTTP interval
is at least 120 seconds. At 12 MiB both `send` and `push_combat` stop until midnight
(`live.py:1012–1035,1070–1077`). Raising a Cloud quota cannot change those branches.

### What Cloud does

* `cloud/account.mjs` remembers the helper identified by an accepted live heartbeat,
  including socket captures. The upload user agent is constant. Market and combat PUTs
  lack a version. The initial live checkpoint identifies a replacement helper before its
  market PUT. Versionless plain HTTP is counted provisionally. Gzip, a socket or a
  checkpoint identifies a capped versionless client. The addon version is independent.
* The Durable Object keeps the accepted HTTP tally with the account's daily usage.
  Midnight drops the tally and deadlines while retaining the helper type and burst bucket.
  The ordinary byte counter includes socket replies, saves, catalogs and even admitted
  requests that fail validation. Those bytes never enter the helper tally. On a mid-day
  rollout, Cloud can seed it once from the existing daily, salted upload metrics for
  live, combat and market. Missing or delayed telemetry can leave that first day short.
* `cloud/helper-budget.mjs` lets the first 2 MiB through at normal speed. From 2 to 4 MiB
  the market delay grows to its full value. After each accepted market, estimate the
  number of similar scans that fit in 75% of the remaining 11 MiB budget. Divide the
  time to UTC midnight by that number. A rejection never moves the deadline. The
  authenticated account checks the deadline before reading the body and rechecks
  with the actual wire size inside the serialized admission step.
* Frequent HTTP checkpoints alone can exhaust the helper. They share a ceiling starting
  at 4 MiB and increasing by 6.5 MiB over the UTC day. Compact combat and an unanswered
  recent live question get an additional 512 KiB. A confirmed close and its following
  market within 60 seconds can use the last MiB. A PUT that would reach 12 MiB waits.
  This leaves room for the usual close without guaranteeing that any size will fit.
* A refusal returns 429 and an integer `Retry-After`. Each wait is capped at 600 seconds
  with a socket, 120 without one, and the remaining UTC day. The market can take
  several waits. The helper keeps its old digest until success and retries the newest
  document. The 0.4.44 close receipt clears `was_active` before the market succeeds
  (`live.py:1111–1112`), so refusing a routine market immediately after close could
  strand it until the next login. The close allowance handles that case.

* A `/live` capture can be refused with 409 `outdated_upload`, for example until the save
  that completes a character switch arrives. A helper restarts on a switch and owes a
  checkpoint, so it resends on every new log line. Within a minute it exhausts the burst
  allowance, whose 429 pauses saves, and a socket reply can then be refused as well. A market retry in between has the
  same effect. From 0.4.36 `refusalDelay` in `cloud/helper-budget.mjs` answers these
  refusals with `live_interval` instead: 15 seconds for five minutes, then 30 while the
  player is asking questions and 60 otherwise. `older_capture` and similar reasons keep
  409 for the first refusal, and a confirmed close always does. Releases through 0.4.35
  apply every wait to all endpoints, so they keep 409. `tests/helper_refusal.py` replays
  15 minutes of both answers in the released uploaders.

The 0.4.44 HTTP pause is normally a **shared file**, with up to 60 seconds of jitter.
Without a saved pause the helper uses `retry_at`. A market refusal can therefore also
delay combat, fallback, close, snapshot and catalog sends. Only `live_interval` on
`/live` gets separate handling from 0.4.36 onward. See
[`sync.py:128–191`](https://github.com/hubeiqiao/foreverlink/blob/v0.4.44/companion/sync.py#L128-L191)
and `live.py:1051–1062,1302–1306,1405–1422`. Socket pulls use a different pause file,
can deliver queued combat, and omit the market. Forcing every account below 6 MiB
would further reduce scan and fallback freshness. The connected scan path, requested
captures and socket pulls are independent of the ordinary two-minute slowdown.

### Release audit

Each row covers every tag in its inclusive range. Suffixes refer to 0.4 releases.
The earlier limits and missing client features apply until the release that adds them.

| Tags | Transport and gaps relative to 46 | Cloud handling and remaining limits |
|---|---|---|
| 2–3 | Root `live.py` uses the basic uploader, no Cloud scheduler, socket, gzip or tally. | Original PUTs still work. Its fixed error backoff cannot follow an adaptive hint. |
| 4–8 | `CloudUploader` reads the interval and numeric 429 delay. No gzip, tally, status poll or socket. | Ordinary limits only. A question cannot wake a sleeping HTTP client. |
| 9 | First 6/12 MiB tally, gzip and numeric retry (`live.py:788–789,859–862,892`). No version, socket or expedited close. | Count the initial plain live body, recognize gzip negotiation and pace later writes. A close still depends on the normal HTTP loop. |
| 10–14 | Versionless socket, status, outbox, checkpoint, close and renewal. Pulls wait for the capture loop and socket polling. | Socket and checkpoint identify these releases. The status GET uses urllib's default user agent, which can be blocked before it reaches Cloud. |
| 15–21 | `heartbeat.companionVersion` begins at 15 (`live.py:1170`). Status still uses urllib defaults. | The version selects the policy. Cloud cannot rewrite a client request blocked upstream. |
| 22 | Named status user agent and degraded-status handling. | Same polling socket loop as 10–21. Cloud accepts valid late replies. |
| 23–25 | Immediate socket wake and separate reader. Even a changed scan waits for the interval (`v0.4.25 live.py:936–956`). | For 10–25 with an open socket, cap the idle hint at 60 s. Preserve the normal active hint and disconnected cadence. The helper reads new hints only on successful live HTTP. |
| 26–30 | Changed markets can bypass the idle interval after 60 s. Unknown process state can set a close header. | Cloud expedites only an explicit false heartbeat. Through 30 an outdated close may retry repeatedly. A conflicting capture cannot be acknowledged safely. |
| 31–32 | Suppress the same outdated close, still use shared HTTP waits. | A 401 can disable the running uploader through 32. Cloud cannot replace an invalid credential or clear local state. |
| 33–35 | Per-endpoint negative receipts. No independent combat PUT. | 429 keeps the scan retryable. A pinned older history batch can hide a fight. Cloud can request one follow-up after an ACK when it detects a gap. |
| 36 | Compact combat, separate live-interval wait and updated outbox. | A market 429 still shares the HTTP pause. Only socket pulls can refresh fights during that wait. |
| 37–44 | Same scheduling as 36 with startup network retries. No later bank checkpoint repair. | Server-side bank filters preserve prior evidence. Cloud cannot re-read a local log or diagnose an unreadable save. |
| 45 | Local bank repair and clearer waiting logs. Still has the small limits (`live.py:905–906`). | Same pacing as 36–44. |
| 46 | Local guards are 512 MiB and 1 GiB. | No helper pacing. Standard account and service limits still apply. |

The 0.4.46 server changes apply across versions. `cloud/protocol.mjs` grants ordinary
accounts 8,192 uploads and 448 MiB per UTC day. `spendUpload` shares a 40-request,
48 MiB burst across transports, refilling 20 requests and 16 MiB per minute even
across midnight. `#freshLive` and `#resumePull` can reuse or refresh a missed read
on socket-capable helpers only. Checkpoint ACKs postpone fallback only for a real
checkpoint. Deferred Durable Object updates (`server/deploy.mjs`, up to 900 seconds)
reduce socket disruption for every version. The saved, closed and reconnecting
wording in `server/live-tools.mjs` and `server/mcp-core.mjs` applies to every capture.
It cannot distinguish an offline PC from a local cap without a new report.

Several other differences happen before an upload reaches Cloud. Each release
below is the first with that local change. Earlier tags retain the gap.

* **Setup and approval.** Releases 6 and 7 improved Windows setup, reusable codes
  and browser approval. Release 12 preserves the Cloud account on reinstall.
  Same-computer approval was optional in 14, enabled in 15 and refined in 17–18
  (`companion/pair_page.py`). Cloud still accepts the earlier approval flows.
  It cannot modify a running local page, recover a lost credential or open a port.
* **Combat.** Release 10 added `combat_history.py` and 13 added `raid_history.py`.
  Release 18 rereads the newest log across helper changes and replaces queued
  encounters when group data becomes available (`live.py:1048,1083`). Release 32
  expires group data from local retries (`history_outbox.py:25`) and backs off
  when a throttle lacks a usable delay. Cloud enforces its own retention and
  provides numeric waits. It cannot reconstruct a missing fight or prune a PC's queue.
* **Character and catalogs.** Before 25 the helper may not follow a character
  switch within an approved account (`v0.4.25 live.py:1226–1228`). Cloud keeps
  character records separate and cannot infer a switch that never arrived.
  Release 27 bundles the CBOR reader for packaged Questie tables (`optional_cbor.py`).
  Release 37 reads the local gear catalog (`questdb.py:133`). The older helper
  can still supply the active spec shortlist, with less detail.
* **Local files and startup.** Release 34 supports owned sync links and checks
  Windows directory access (`wow_paths.py:197–203`). Release 37 retries network
  startup failures (`sync.py:100`). Release 45 rebuilds unreadable bank checkpoints
  (`live.py:198,287,1257`). Cloud can preserve an earlier valid bank but cannot
  read a linked directory, wait for the local proxy or replay a missing log.

These are account-level estimates. Simultaneous mixed releases sharing a credential
cannot be distinguished on a versionless market PUT. The last accepted live
identification wins. A lost HTTP response, PC clock skew, local restarts, a large
close, or prior usage outside Cloud's observation can separate the two tallies.
Cloud cannot restart an already stopped helper, recover a scan never sent, wake a
closed process, change local socket size limits or remove a persisted pause.
The addon and inventory exceptions below still apply.

### Sixteen-hour replay

`tests/check-cloud.mjs` sends the actual gzip bodies from `tests/long_play.py` to
the bundled Cloud account and returns its HTTP status, headers and error body to
each uploader. The synthetic day starts at UTC midnight. It has a 12,600-item
scan (about 153 KiB compressed) every eight minutes, 960 scheduled fights and
a five-second socket interruption every five minutes on the helper. After the
last in-game scan at hour 16, there is an hour without scans, then a new scan
at logout. The helper stays open and uses maximum retry jitter.

| Helper | Accepted HTTP bytes | Live / market / combat PUTs | Pacing responses | Logout scan delay |
|---|---:|---:|---:|---:|
| 0.4.44 on `eef992f` | 12,706,279 | 44 / 55 / 432 | 0 | Never arrived |
| 0.4.44 with pacing | 9,199,762 | 32 / 40 / 235 | 85 | 265 s |
| 0.4.36 with pacing | 9,199,769 | 32 / 40 / 235 | 85 | 265 s |
| 0.4.46 | 28,710,057 | 104 / 122 / 960 | 0 | 0 s |

Before pacing, the last accepted scan was at 7 h 12 min and the helper printed
its midnight pause. With pacing, the longest gap between accepted scans during
continuous scanning was 36 min 40 s. Both frozen helpers sent the freshest scan
on retry and delivered the logout scan with the close. Cloud returned 80 of the
85 refusals before consuming the body. The replay models successful socket
delta acknowledgments every five minutes, so combat PUT counts exclude fights
acknowledged through the socket. A separate test requests a real socket capture
during a market wait. These are fixture measurements, not a live game session.

## Before the fix

This audit compares the current addon's observations against released parsers, upload projections and
the previous server projection. All version suffixes in the table are in the 0.4 series. A **No**
means at least one listed value would be lost. Helper 10 introduced an explicit nested whitelist.
Earlier helpers forwarded arbitrary owner sections, with separate handling for identity and events.

| Addon | Observation or change | 2 (H_min) and 4 | 10 | 25 | 31 | Reason |
|---|---|---|---|---|---|---|
| 33 | `travel.flights.at`, `nodes[].id/name` | Yes | No | No | No | 10 lacks travel. 21–32 whitelist only options. |
| 3–4 | `equip` durability, suffix ID and display/name, `stats.itemHitPercent`, quest summary and objective text | Yes | Yes | Yes | Yes | Native data or whitelisted fields. Player objectives exclude personal text. |
| 6 | `recipes[].mats` counts, `offers.nextWeeklyReset`, `npcs[].since` | Yes | Yes | Yes | Yes | Numeric pairs and offer fields survive. |
| 7 | Pet abilities/ranks, action bar, talents, training points, `lastSeen`, pet spellbook reads | Yes | Yes | Yes | Yes | Native pet and spell fields. See the diagnostic exception below. |
| 7 | Pet talent unavailability reason, including the last pet | Yes | No | No | No | Strict helpers retain status only. The collector has one fixed reason for this status. |
| 8 | Reagent bag and tabbed bank counts | Yes | Yes | Yes | Yes | Same item/count pairs. |
| 10 | `mail` counts, stock, expiry, money, COD, return flag, kind and own-alt sender | Yes | Yes | Yes | Yes | Native inbox fields. No compatibility copy of mail. |
| 10 | Owner boss `threat` ID/time, maximum, aggro count and samples | No | Yes | Yes | Yes | Early uploaders send a standalone section which the server ignored. 10+ join it to combat locally. |
| 13 | Equipped `itemLevel` | Yes | No | Yes | Yes | Absent from the first equipment whitelist. |
| 21 | `meta.hearthCooldown` and `travel.options` including equipment, spell cooldowns and reagents | Yes | No | Yes | Yes | New nested field and new kind. Bind location and spellbook rows already pass. |
| 23 | `auctionPending.notices/owned/lots`, `auctionResults.pendingDeposits` and `items[].deliveredAt` | Yes | No | Yes | Yes | New kind, list and timestamp. |
| 24 | `equip` stats, suffix name, set ID/name, `bags.gear`, `bank.gear`, `stats.rangedHitModifier` | Yes | No | Yes | Yes | New fields inside item rows and new gear lists. |
| 26 | Auction house/commodity updates | Yes | Yes | Yes | Yes | Release changed helper push timing. The addon diff is version-only. |
| 28 | `legacy.spent/earned/max`, `exploration.zones[].mapID/artID/explored` | Yes | No | No | Yes | Existing trees and currency totals pass. New totals and exploration need support. |
| 28 | Auction purchases, `status=bought` and `pricePaid` | Yes | No | No | Yes | Old result enums and numeric fields omit both. |
| 29 | `legacyChallenges.items`, completion, dates, account flags, criteria counts, IDs and progress | Yes | No | No | Yes | New kind. |
| 30 | Current `player.name` | No | No | No | Yes | Earlier parsers strip the name with realm and GUID. |
| 30 | `bags.itemNames` | Yes | No | No | Yes | New dictionary. |
| 30 | Instance location without coordinates, refreshed PvP rank, Honor and equipment IDs | Yes | Yes | Yes | Yes | Existing fields populated by new API reads and refresh events. |
| 31 | `achievements.open`, category, progress, unfinished criteria, both truncation flags | Yes | No | No | Yes | Old projections retain completed/total/points only. Addons from 0.4.66 no longer send this kind. The Worker still accepts it. |
| 32 | Replicate scans, price depth, references, faction/neutral house and owned-auction fallback | Yes | Yes | Yes | Yes | Reuses `ahScan` and owned listings. The helper splits houses on the market route. |
| 7–24 | `hello.caps` API flags for pets, mail, threat, item level/stats/sets, cooldowns and flyouts | No | No | No | No | Early uploads carry the flags but the server omitted some names. Strict helpers omit the dictionary. |

The other releases through 34 add no live observation shape. Guide, chat safety, linked-folder
handling, helper-only combat-log metrics and upload scheduling are outside the addon wire format.
No helper can infer data the client did not collect. A flight map still requires a visit.

## Transport and checks

The addon continues to emit native records. It writes selected fields to the same log under reserved
`recipes` profession keys beginning with `!FLK1:`. Each name carries at most 500 UTF-8 bytes of JSON,
below the old helper's 512-character limit. These records never replace the addon's saved recipes.
They use the live log path, so SavedVariables alone cannot deliver the extra fields through a strict old helper.
Helpers 0.4.35+ drop the `!FLK1:` keys and send native fields. Cloud removes the reserved records,
accepts only named fields through the normal section validators and prefers native values. Owner threat
uses the early helper's existing section and the combat encounter ID and time window.

An empty bank carries a positive `emptySlots` count after the addon checks the open bank's
capacity and free slots. The `!FLK2:bank` log supplement carries only this number for helpers
that drop the native field. The Worker requires a matching empty bank log at the same event time.
An unmarked empty list, including a SavedVariables-only replay through a strict older helper,
leaves the last bank and timestamp intact. Without a prior read the count stays unknown.
The native helper removes this supplement from professions and omits BagBrother banks
without any usable item counts, including when paired with a pre-fix server. The server
independently filters these saves. A legacy tab-5 bank without an Era base is partial
because helpers 0.4.2 and 0.4.4 stopped at tab 11. Its positive counts are a fallback
only when no complete inventory exists. Missing items in that fallback have unknown counts.

`node tests/check-bank-compat.mjs` runs the working helper against server `288412e` and
checks cold recovery of a heartbeat-only delta written by that server.

`node tests/check-old-helpers.mjs` replays the Lua harness through pinned releases 2, 4, 9, 10, 25, 31,
32, 34, 35, 36, 38, 44, 45, 47 and the working helper. It compares Worker output with native observations before projection.
A shallow checkout needs access to the public pinned commits. `tests/check-cloud.mjs` also reads the
flight map back from the hosted Worker fixture through the existing character travel query.

## Guild bank in 0.4.48

The [0.4.47 parser](https://github.com/hubeiqiao/foreverlink/blob/v0.4.47/companion/live.py#L626-L648)
retains an unfamiliar section locally. Its [upload projection](https://github.com/hubeiqiao/foreverlink/blob/v0.4.47/companion/live_schema.py#L346-L359)
drops it. The addon emits the native `guildbank` record and a reserved `!FLK2:guildbank`
copy in the log. The current helper sends only the native section. Older strict helpers
need the log path for Cloud. The Worker and local MCP reader consume the reserved copy
before listing professions. The copy uses the same 500-byte pieces and a 32 KiB
ceiling. Each visit replaces earlier coverage. Rows are `[itemID, count, slot]`
under a tab with its own index, name and observation time.

The expanded capability bit string uses `!FLK2:hello` so 0.4.35–47 can forward the new API
flags. The Worker also decodes the shorter `!FLK1:hello` bit string from earlier addons.
`tests/check-cloud.mjs` replays a 0.4.47 upload through the hosted account and a cold restart.

## Saved recipe lists

`General.log` starts again with each game launch, and `ForeverLinkDB.last.recipes` keeps only the last profession window read. A list read while no helper followed the character was therefore lost. At login the addon sends every list in `ForeverLinkCharDB.recipes` once, as an ordinary `recipes` record with its original capture time from `recipeSaves`, for professions the character still has. Lists saved before `recipeSaves` existed carry the date of the first release, so any dated copy wins. `recipes-replay` in `tests/check-old-helpers.mjs` replays this through each released helper.

Addons before 0.4.60 do not send saved lists again, and a restarted helper cannot resume a log that the game has emptied. The Worker therefore keeps each stored list with its own date when an upload lacks it (`keepRecipes` in `server/mcp-core.mjs`). It drops the list once a newer skill list shows two other primary professions or a lower skill cap for that profession.

## Bank names, item quality and rested experience

Released strict helpers drop these fields, so each also has a log supplement with the time of its native record.

* `!FLK2:bankNames` is one string, `id name|id name`, with the bank bags first and then the highest item IDs. It stops
  at 1500 bytes because released helpers repeat it in every reply. Items with a gear row are left out, since that row
  carries the name. Names beyond the limit stay unknown until the helper sends `bank.itemNames` itself.
* `!FLK2:equipQuality` lists pairs of inventory slot and item quality for the equipped items.
* `!FLK2:group` also carries `rested`. It is left out when the client gives no readable value.

Unspent talent points use the native `talents.unspent`, which every helper passes.

## Which slot holds what

No released helper has a field for it, so the standalone records `!FLK2:bagLayout` and `!FLK2:bankLayout` carry it in every
version from addon 0.4.69. Each holds one text, `slots`: `container:cell,cell;container:cell`, in slot order. A cell is an item
ID, with `x` and the count above 1. An empty cell is an empty slot, and the empty slots at the end are left out. The text comes
from the slot reads that already make `bags` and `bank`. When an item has no readable ID, nothing is sent.

Sorting changes the slots and no total, so the text is not part of the `bags` record. The 15-second ticker sends it outside
combat, only when it changed, 10 seconds after the last change (60 at most) and at most every five minutes for each record.
Logout sends the last one. The time is that of the read. A full backpack, four 18-slot bags and a 36-slot reagent bag with
another item in each of the 124 slots take 1,667 log bytes, and nine full 98-slot bank tabs 10,678. Released helpers repeat both in every
socket reply, at most 12 KiB more in that case. The limits are 4 and 12 KiB. `tests/check-helper-cost.mjs` measures this.

The server drops a record with one bad cell, because every later slot would be wrong. It keeps the last bank slots when a
restarted helper no longer has them. An item whose total differs from the `bags` or `bank` record gets no place in the answer.
`tests/check-old-helpers.mjs` replays both records through every pinned helper.

## Loot origin

Helpers from 0.4.10 keep `origin` on a loot event only as `loot`, `pushed` or `crafted`. Addons before 0.4.67 wrote `push`
and `created`, which those helpers drop, so quest rewards and crafted items arrived without an origin. The addon now uses
the helpers' words and the server accepts both. Deploy the server before the addon.

## Recipe difficulty

The native recipe rows already carry learned spells, products, yields and reagent counts. The addon adds a General.log-only `!FLK2:recipeColors` record. The prefix is padded with underscores to 121 characters and followed by the profession name so that opening a second window does not replace the first. Each 500-byte recipe-name chunk carries part of a JSON object with rank, an ordered roster checksum and one character per recipe. The codes `o`, `y`, `g`, `t` and `?` mean orange, yellow, green, grey and unknown. A color change refreshes both records even when the native rows are unchanged. From 0.4.76 the same object can carry `needs`: `names` lists each distinct requirement of the profession window as `[type, name]` (0 station, 1 tool, 2 place), and `rows` has one comma-separated entry per recipe with their positions, `?` when unread. A list over 3,000 bytes is left out so that the colors always arrive.

The Worker and local reader require the same profession, timestamp, rank and ordered recipe identities. They discard malformed or unmatched supplements. No prices, player names or additional reagent lists travel in the vector. Legacy Craft rows without a profession difficulty, including pet-training availability, provide no skill-up estimate. The synthetic replay in `tests/check-old-helpers.mjs` covers modern and legacy trade windows, Craft, a linked window exclusion and the released helper upload path including v0.4.36 and v0.4.44.

## Characters that share an ID

A reserved `!FLK2:owner` record follows every `player` record with the same time. It carries a random `token` for the
character, `since` (when this login loaded the addon), `siblings` (tokens of other known characters with the same first
name in the same realm group) and `open` (an older addon recorded another such name). `open` alone never creates a second
record, because it can be this character before a rename. In the saved file only, the last equipment record also carries `login` with `token` and
`since`. Helpers pass it on in the snapshot. Cloud removes it after filing the save, and a self-hosted Worker removes it before storing. The record never contains a GUID, name or realm. The addon sends a
fresh `player` record before each `hello`, because Cloud ignores a token older than the last login line.
`server/namesakes.mjs` reads it, and `tests/check-namesakes.mjs` replays it through 0.4.38, 0.4.44 and the current helper.
`tests/check-ordinary-player.mjs` sends random play of one character to the release before this record existed and to the
current code, and requires equal answers, storage and refusals. `tests/check-namesake-rollout.mjs` covers the new addon on
that release and a rollback after two characters were separated.

## Daily gold totals from Journalator

Current Journalator versions save the ruleset (PvP, PvE) as the realm. Released helpers without a Bagnon save drop those
rows, so the addon counts them itself. The standalone `!FLK2:ledgerDays` record holds `from` (start of the covered time),
`recorded` (whether any entry of this character was ever read), `kinds` (names separated by commas), `first` (UTC day number)
and `days`. In `days`, `;` starts the next day and `,` the next kind, and an empty cell has no entry. Kinds and signs are
those of `ledger_entry` in `companion/character_context.py`. `false` means that Journalator is loaded but unreadable.
Without Journalator the addon sends nothing.

Journalator keeps its newest store open as a plain table and compresses older ones, at about 1,500 rows each. The addon
unpacks each older store inside the 30-day window once, five seconds apart and never in combat, and keeps only its daily
sums in the character's SavedVariables. Totals are replaced per store, so a row cannot count twice. A store that cannot be
unpacked ends the covered time there. The record is checked at login, every five minutes and at logout, and is sent only
when it changed. Thirty full days with twelve kinds take less than 3 KiB. The limit is 4 KiB, and the oldest days go first.
`tests/check-old-helpers.mjs` replays the record through every pinned helper.

## Fields of the character panels

Helpers up to 0.4.65 drop fields they do not know, so 0.4.66 sends these through carriers beside the older record of the
same time. The cloud joins them to that record.

| Carrier | Record | Fields |
| --- | --- | --- |
| `!FLK2:skills` | `skills` | `other`, `collapsed` |
| `!FLK2:talents` | `talents` | `specGroups`, `unspentGroups` as `[group, points]`, `unreadGroups` |
| `!FLK2:statsSheet` | `stats` | dodge to `attributeBuffs`, the character sheet's own numbers |
| `!FLK2:rep` | `rep` | `flags`: faction IDs in `atWar`, `inactive`, `accountWide`, and `watched` |
| `!FLK2:currencies` | `meta` | `currencyDetails`, `currencyCollapsed` |
| `!FLK2:spellbook` | `spellbook` | `passive`, `lowRanks` with `[spell, rank]`, `future`, `futureTotal` when more than 120 are left |
| `!FLK2:barExtras` | `actionbars` | `other`, `stances` |
| `!FLK2:pvp` | `pvp` | adds `season` and `nextReward` |
| `!FLK2:hiddenNow` | none | `kinds`: `auras` or `stats` while the game hides them |
| `!FLK2:checked` | none | `readAt`, `kinds`, `failed` |

`auras.unavailable` makes every helper delete the last buffs, and a record with only health and resistances would replace
the last stats. So a hidden read sends neither. `hiddenNow` says that the last record is not current, and an empty `kinds`
ends that.

A field that was not read is absent. An empty `currencyCollapsed`, `passive` or `unreadGroups` was read and has no entry.
Addons up to 0.4.65 sent yesterday's dishonorable kills as `yesterdayHonor`. The cloud drops that field.

## What may be called current

A record is written when its values change, so an old record is either still true or a missed change. An upload cannot tell
them apart. Every two minutes outside combat, and after each full sync, the addon after 0.4.86 compares `player`, `equip`, `bags`,
`quests`, `skills`, `rep`, `talents`, `stats` and `auras` with the game, one kind per frame. It sends a record for each
difference and then `checked`. `readAt` is when the comparison began, `kinds` are those whose read arrived, and `failed` names
the collectors that raised an error. A check that falls into combat runs two seconds after it.

The cloud calls a section `current` only through `readAt`, or through its own record when that is newer, and for at most 330
seconds. Otherwise it is `as_of` its last read. Addons without `checked` stay current through their last record of any kind. They
leave bags, skills, reputation, talents, stats and buffs for the end of a fight, so these say that a recent change may need a `/reload`.
Helpers without this kind pass the carrier on as a recipe list. `tests/check-old-helpers.mjs` runs 0.4.79 and older ones.

## Countdowns in 0.4.66

A hearthstone or teleport cooldown that only counts down no longer writes `meta` or `travel` again. The last record already
says when it ends, and the next one follows when it ends, moves by more than two seconds or something else changes. The
shared global cooldown counts as ready. `companionPets` is sent only by a client without a pet journal.

## The game's Statistics tab

No released helper has a field for it, so the standalone `!FLK2:statistics` record carries it in every version. `rows` holds
`[statisticID, value]` for everything the tab lists: a number (0 when the game shows `--`) or the game's own text, such as
gold. A statistic the tab hides or the addon cannot read is left out, never sent as zero. The cloud adds the names from
`data/achievement-titles.json`.

## Stable, gear sets, titles, Legacy rewards, weapon enchants and pet care

No released helper has a field for these, so each has its own standalone `!FLK2:` record in every version.

| Record | Contents | Limit |
|---|---|---|
| `beastTraining` | From 0.4.72: `readAt`, `pet` (`name`, `family`, `level`), `names`, `rows`, `hidden` (service types the filter leaves out), `earlier` | 16 KiB |
| `stable` | `readAt`, `slots`, `maxSlots`, `nextCost` and `pets`: `slot` (1 is the current pet), `name`, `level`, `family`, `loyalty`, `loyaltyLevel`, `happiness`, `xp`, `xpNeeded`, `abilities`, `foods` | 8 KiB |
| `gearSets` | `usable` and `sets`: `name`, `worn`, `lost`, `items` as `[slot, itemID]`, `ignored` slots | 12 KiB |
| `titles` | `current` (0 when none is shown) and `known` as `[titleID, name]` | 8 KiB |
| `legacyTrack` | `level` and `levels`, each with its `rewards`: `kind`, `id`, `name`, `collected` | 8 KiB |
| `weaponEnchants` | `readAt` and `rows`: `slot` 16 to 18, `id`, `expiresAt`, `charges` | 1 KiB |
| `petCare` | `name`, `level`, `xp`, `xpNeeded`, `foods` of the pet that is out | 1 KiB |

One value that is restricted, missing or of the wrong type drops the whole record, so a partial list never passes as
complete. The addon tries again after five minutes. An empty list is sent only after a second read confirms it. A reward track with a level that has no
reward, or a reward without a name, is sent only when a second read a minute later is equal. A record
above its limit is sent as `false`. The cloud checks each record again and rejects it whole.

A `beastTraining` row is `name,state,rank,cost,level,spell,needs`, rows joined by `;`. `name` and `needs` (joined by `.`) count from 1
in `names`, `state` is 1 `used`, 2 `available` or 3 `unavailable`, and an empty cell was not given by the game. `earlier` has at most
eight groups with `at`, `family` and `rows` as `name,state,rank,spell`: abilities that an earlier read showed as used or available and the
newest one does not show as strongly. Teaching an ability turns it from available to used, so the proof that it could be taught stays.
The addon reads the list 0.3 seconds after the last trainer event, only while the trainer type is Pet, and drops the whole read when a
name has not loaded. From 0.4.72 the abilities in `stable` also have their `rank`.

The addon reads the stable while its window is open, keeps the last read in its own per-character save, and sends it again
after login with the old `readAt`. The other records are read on the shared 15-second tick after a matching event, outside
combat, and only a change is sent. Pet XP alone is sent at most every 2 minutes and weapon charges alone at most every
5 minutes. A running enchant timer is not a change, because `expiresAt` is a fixed time.
`readAt` and `expiresAt` both use the PC's clock, and the cloud corrects a clock it measured as fast. It counts down only
while the feed is live and no login came after the read. Otherwise it gives the time left when read.
Two pets can share a name. When another pet comes out, `petCare` first becomes `{"changed":true}`, before the pet's own
record, until the new pet is read. The addon tells pets apart by GUID, which never leaves the game.
`tests/check-old-helpers.mjs` replays all of these records through every pinned helper.

## The game's journals and logs in 0.4.66

No released helper has a field for these, so each one is a standalone `!FLK2:` record in every version. Except for a turn-in, they are read outside
combat, sent only when they changed, and long lists are read a few rows per frame.

| Record | Holds | Limit |
|---|---|---:|
| `completedQuests` | `base` and `gaps`: the sorted quest IDs as differences. Sent once per login, and again when it grew by more than 250 or lost quests | 16 KiB |
| `completedQuestsNew` | The quests added since, for the full list with the same `base`. Sent at each turn-in, also in combat | 2 KiB |
| `questDetail` | `logged`, `read`, `collapsed` and a row per quest: flags, tag and rewards | 14 KiB |
| `mountList`, `petList`, `toyList` | `total` and rows of ID and name. Toys add `of` and `listed`, mounts `unread` | 12 KiB each |
| `appearances` | Category, collected and total | 4 KiB |
| `flightMap` | Node, name and 1 for discovered | 12 KiB |
| `lockoutDetail` | Size, extension and bosses per lockout, and `world` bosses | 6 KiB |
| `auctionBids` | Bids on own listings and own bids, per auction house, with a 0 when rows are missing | 10 KiB |

A list that does not fit has fewer rows than its `total`. A value the client hides, or a function it lacks, sends nothing, so
the answer names what is missing. An empty journal is sent only after a second read a minute later. The Worker ignores
`completedQuestsNew` with another `base`. No bidder, seller, custom pet name or quest text is sent.
`tests/check-old-helpers.mjs` replays the records through every pinned helper.

## Boss health at a wipe

`!FLK1:encounterEnd` holds only the latest pull, and helpers from 0.4.35 drop it. The standalone `!FLK2:bossHealth` record
carries the newest 40 wipes instead: `file` and `since` (see below) and `rows`, one text with
`time,encounterID,difficulty` and then `creatureID,percent` for each boss, rows separated by `;`. The values come from the
sixth value of `ENCOUNTER_END`, only in a dungeon or raid. A pull with a restricted, missing or impossible value is left out
whole, and an `error` line with `kind` `bossHealth` in the local log gives the reason (`empty list` on every wipe seen so far). A living boss is never sent as 0. Creature names stay in the game. The limit is 3,000 bytes and the oldest pulls go first.

The list lives in the character's SavedVariables, which a crashed client never writes. The server therefore merges each
record with the one it already has (`mergeHistories` in `server/history-schema.mjs`), so a pull that arrived once stays for 14 days.

This record and the two below carry `file`, a random number made when the saved history was created, and `since`, that moment.
Two computers, or a file that was deleted and made again, have different numbers. The server adds their counts. Of two versions
of one file it keeps the later one, so a repeated or late upload never counts twice. It keeps the 16 files seen last. Each
file has its own capture time, so `withoutUncertain` can withdraw the file of an unproven login and leave the others.
A folder copied to a second computer keeps its number: then the larger count of the two stays, which is a lower limit.

## Time ledger

`!FLK2:timeLedger` is a standalone record with text tables, rows separated by `;` and cells by `,`. An empty cell means the
client did not give the value.

- `first` is the hour (Unix time / 3600) of the first row. Other times are offsets from it.
- `rows`: hour, place number, level, active seconds, AFK seconds, experience, the part gained while rested, the part from quests, gold change.
- `places`: `m<map ID> name` or `i<instance ID> name`. `quests`: quest ID, time, experience, copper (newest 40).
- `levels`: level reached, time, recorded seconds on the level before.
- `gold`: day, then copper by quest, loot, vendor in and out, mail in and out, auction house, the net change, and how many changes that was (31 days).

The 15-second ticker only adds numbers. The record is written outside combat, at login, at logout and at most every ten
minutes, and never for AFK time alone. It is at most about 7 KB: the oldest rows go first. The server keeps up to 400 rows and
merges by file, hour, place and level, taking the version with more seconds (for gold, with more changes), so rows the addon dropped or a crash lost stay.

## Loot by creature

`!FLK2:lootLedger` is a standalone record: `file`, `since`, `skipped` (loot windows left out), `names` (`creatureID name`) and `rows` with
creature ID, counter start (server time), first day, corpses looted, how many of them in a group, 1 when more than 60 kinds of items dropped, and then
item ID, corpses with it and count for each item. The newest looted creature comes first.

A corpse counts once, when the client names the source of every slot in the window (`GetLootSourceInfo`). If a slot has no
readable source or item, the whole window is left out. `LOOT_READY` and `LOOT_OPENED` belong to one window until `LOOT_CLOSED` or
another corpse. A window that follows a skinning, herb, ore or pickpocket cast within 3 seconds is not counted. The cast explains
one window only. The IDs of the
newest 200 corpses stay in SavedVariables and are never sent. The timing rules are those of the time ledger. The record is at most
about 6.5 KB. The server keeps up to 400 rows of a creature in one file and 18,000 item counts, newest first.

The addon keeps 200 creatures. One that was dropped and is looted again gets a later counter start. The server then closes the
old counter and adds it to the new one once. An upload with an earlier start changes nothing.

`false` means that the client has no `GetLootSourceInfo` or `GetNumLootItems`. The answer then says that loot sources cannot be read.

## A list or scan that was read and not kept

Released helpers replace the text of every `error` record, so the server never learned why a recipe list or full scan was missing.
`!FLK2:readFailures` is a standalone record from addon 0.4.71 with one field, `rows`: the newest failure for each profession or auction
house of this session, at most eight. A row has `kind` (`recipes` or `scan`), `at`, `listed` (recipes or auctions in the list), `read`
(learned recipes, or auctions with an item and a price), `reason`, and `id` (skill line) or `house`. It has no names. A count that could
not be read is left out.

Reasons: `combat`, `closed`, `switched` (another profession tab), `timeout` (20 seconds without a learned recipe), `changed` (the list
was replaced while it was read) and `unreadable` (more than 5% of the auctions had no item, count or price). Nothing clears a row. The
server uses it only while no newer list or scan exists.

## How often suggestions are used

`!FLK2:hintUse` is a standalone record from addon 0.4.75 with one field, `rows`: `[UTC day, kind, shown, opened]` for the last three days.
The kinds are those in `hintKinds` (`server/live-schema.mjs`). `off` counts how often the player switched suggestions off. Addons after 0.4.86 no longer show `reward` and `bags`, but the list keeps them: one unknown kind drops the whole record, and older addons still send them. Each record has the whole totals, so a
repeat changes nothing. Cloud takes the record out of the capture on arrival and keeps the highest totals per day in `daily_hints`,
apart from the character. A self-hosted Worker and local mode drop it. `npm run usage` prints the totals.

## What vendors sell

`!FLK2:vendors` is a standalone record from addon 0.4.70: `file`, `since`, `skipped` (vendor windows whose NPC had no readable ID),
`rows` and `more` (IDs of vendors seen whose list had no room). A row has the NPC ID, the time, the list state (0 complete, 1 may be
filtered, 2 incomplete), the number of slots shown, 1 when the vendor has recipes or costs other than gold, map ID, position in tenths of a
percent (-1 unknown), NPC name, zone, the slots and the names of the recipes and items with other costs (`id name;id name`).

A slot is `item,stack,price,stock,flags` and then kind, ID and amount for each other cost (kind 1 is a currency, 2 an item). Empty
cells at the end are left out. Empty means a stack of 1, an unknown price, unlimited stock or no flag. Flags: 1 not usable by this
character, 2 not purchasable, 4 not fully read, 8 the slot sells a currency.

The addon reads only the open window: it buys nothing, turns no page and leaves the class filter alone. Items load after the window
opens, so it reads again when their data arrive, up to 12 times. A slot without a readable ID makes the list incomplete. Any filter
other than "all", or one that cannot be read, marks it as possibly filtered. Such a list is kept beside the last complete one and never
replaces it. The server refuses a complete list with fewer entries than slots.

The 15-second ticker sends it outside combat, only when a list changed and at most every five minutes, plus login and logout. The
record is at most 8 KiB. Lists not sent yet go first, then vendors with recipes or other costs, then the newest. The rest follow in later
records. The addon keeps 60 vendors. The server keeps 60 too, at most 48,000 characters of lists. A vendor with 20 plain items takes about 350 bytes in
all, one with 20 schematics for a currency about 1,300. `false` means the record did not fit.

## Gear in an auction scan

`!FLK2:gearListings` is a standalone record from addon 0.4.71, one per scan at a faction auction house: `v` (1), `at` (scan time), `quick`
(1 for Auctionator's quick scan), `part` (from addon 0.4.74, the percentage of the list that was read when the window closed or the list
changed; absent for a full read), `level`, `seen` (listings read, one per item and suffix), `beaten` (left out because a cheaper listing or
worn gear has at least the same of everything), `more` (no room), `unread` (no link or item data), `why` and `load` (below), `stats` (stat names, `a,b`), `texts`
(effect lines), `rows`, `names`, `own` and `ownNames`.

A row is `item,suffix,price,count,item level,required level,equip place,class,subclass,tooltip read,stats,effects`, separated by `;`, with
its name at the same position of `names`. Stats are `number:amount` and effects `number` or `number=amount`, where the number is the position
in `stats` or `texts` and the amount replaces `#` in the text. `own` rows start with the inventory slot, `b` (bags) or `k` (bank, from links
the addon keeps in `ForeverLinkCharDB.bankGear`), and have no price or count. The server refuses the record when any row is unreadable.

`GetItemStats` can leave out a suffix or the school of spell damage, so the tooltip lines decide. Rings, trinkets and one-handed weapons
need two better listings before they are left out, and weapons and off-hand items are never left out because of worn gear.
Rows are added one per kind of item in turn until the record has about 12 KB. A synthetic scan of 7,400 rows with 1,200 kinds of
gear gives 12,220 bytes (13,384 in the log). The limit is 16 KiB.

After 0.4.82 the record also has `why`, the causes of `unread` as `code:count,...` (absent when nothing is unread): `list` (the window closed
or the list changed before the link was there), `time` (the limit of 300 seconds), `silent` (four requests without an answer), `refused`
(the game answered that it has no data), `nolink` and `info` (the item is loaded, but its link or its stats never came), `error` and `left`
(logout or `/reload`). `load` is `items,requests,unanswered,seconds`: items that were not loaded at first, requests for their data, requests
without an answer after 4 seconds, and the time from the scan to the record without combat. Listings without a link count one by one,
all others once per item and suffix. The addon keeps at most 200 requests open and sends at most 50 at a time, four times a second.
Both fields are strings inside the JSON text that every helper passes on whole.

## How far reading that gear got

`!FLK2:gearReading` is a standalone record beside `gearListings`: `at` (scan time), `state`, `reason`, `part` (percentage of the list) and
`kept` (1 when the listings were saved). The states are `reading` (with `reload` or `logout` when that interrupted it), `paused` (`combat`,
after 30 seconds of a fight), `left` (logout or `/reload`), `lost` (`closed`, `changed` or `unreadable` before half the list was read),
`failed` and `done`. A scan sends two records and at most two more for each long fight or logout. Without the record the server names every possible cause.

At logout the addon saves the unfinished listings in `ForeverLinkCharDB.gearReading` (at most 8,000, none older than a day; 28,000 would be about 3 MB to write and to load) and reads what
the client has loaded. 20 seconds after the next login it reads the saved listings again, without any auction query, and sends the whole
record with the same `at`. The game itself tells a `/reload` from a login. A client that crashes saves nothing, so the last state stays `reading`.

## Which combat of the meter is the boss

The meter's "Current" is its newest combat. Guards that outlive a boss, or a quick next pull, start another one. The addon
then looks the fight up in `C_DamageMeter.GetAvailableCombatSessions`: by the boss's name, or else by a similar length, and
never a combat that was over before the pull. It asks that combat for the player alone. A combat shorter than half the fight
never makes a zero a fact. The fields of `!FLK2:ownfights` are the same.

## State of the damage meter

`!FLK2:ownfights` also has `meter`: `available` (1 or 0, from `C_DamageMeter.IsDamageMeterAvailable`), `reason` (the game's own text) and
`setting` (1 or 0, the `damageMeterEnabled` box; absent when it could not be read). The addon sends it 8 seconds after login and, checked
every 15 seconds outside combat, when it changes. The game can hold numbers while the box reads 0, so the server reports the box, not a verdict.

## Current step in RestedXP Guides

No released helper has a field for the guide step, so the standalone `!FLK2:guideStep` record carries it in every version.
`state` is `active`, `none` (no guide selected) or `absent` (RestedXP is no longer loaded). An `active` record adds `guide`,
`group`, `step`, `total` and `steps`: the steps in `RXPFrame.activeSteps`, each with `index`, `sticky` and up to 12 `lines`
of `text` and `done`. Colors, icons, links and NPC IDs are removed from the text. `false` means that RestedXP is loaded but
unreadable. A player who never had RestedXP sends nothing.

The addon compares every 15 seconds outside combat and sends only a change. The limit is 4 KiB.
`tests/check-old-helpers.mjs` replays the record through every pinned helper.

## Profession cooldowns

The addon sends owner observations through the existing General.log `recipes` stream.
A reserved `!FLK2:craftCooldowns` profession key padded to 121 characters carries JSON in
recipe names of up to 500 UTF-8 bytes. Only the General.log sink receives this record.
The addon sends `complete: true`, an opaque `installationId`, an increasing `sequence` and
rows with `remainingSeconds`. Each profession and the bag tools have their own sequence in
`coverage`. The per-character SavedVariables store generates a random 96-bit ID without
player, account or hardware inputs. It rotates the ID before signed 32-bit overflow or
when the counter is missing or invalid. The reserved FLK1 header stays constant so old
helpers follow General.log order even after a reset. The server orders new observations
from different installations by receipt time and remembers counters for the current
store and 32 previous stores. The ID is omitted from MCP timer responses.

Legacy trade APIs supply recipe lists only. Open each crafting profession to refresh its timers. Only a matching owner window in
`C_TradeSkillUI` can supply a recipe observation, with `C_Spell` for active spell clocks.
An unavailable trade clock cannot turn a generic spell zero into an observation. Carried tools
use `C_Container` independently. Discovery checks new recipes in slices of 40 and retries
interrupted discovery on reopening. Logout reads at most 40 watched spells and two tools.
Captures above 128 rows or 16 KiB are skipped. The server rejects durations above 30 days.

A confirmed player cast triggers a bounded read of a previously observed clock. If the
read cannot replace the estimate, the addon immediately drops that timer or shared group.
The third coverage field records the original sequence for unrelated rows kept in that
profession. The addon commits sequence changes only after every log part was written.

SavedVariables retains the last published sequence per skill line without the readings.
After reload, a scope like `[3, 171, "unknown"]` tells the server that Alchemy sequence 3
is unavailable. A server that received 3 keeps it. A server that missed it discards the
older estimate and dates `unknownSince` at first receipt of the marker.

The latest carrier repeats closed windows and unreadable tool batches with their original
sequences. The server dates each sequence at first receipt. Equal and lower sequences from
that store cannot refresh it. A covered empty list clears that profession. Category 310
shares the longest reading in the collection. Missing members cannot establish a shared
zero or suppress a readable positive. Iron to Gold and Mithril to Truesilver stay independent.

`lastSeen.capturedAt` means first server receipt. The server adds `lastSeen.remainingSeconds`
to that time for `estimatedReadyAt` and recomputes `remainingSecondsNow` at read time. Buffering
can delay the estimate. A positive observation is `cooling` until its estimate passes, then
`likely_ready` with an in-game verification warning. An observed zero is `was_ready_at_capture`.
Missing observations and captures at least 24 hours old are `unknown`. The stdio server
uses monotonic process time. After restart it retains the original receipt and reports
`unknown` until a new reading establishes elapsed time. Always date the answer.

**Follow-up on removal evidence.** After a tool or profession is removed, repeated evidence
of absence does not advance its removal cutoff once its rows are gone. Absence before the
first timer is also not retained. An unseen intermediate observation can therefore restore
an obsolete timer. Track negative bag and skill evidence independently of timer rows.

**Follow-up on multiple installations.** An older reading arriving for the first time
from another installation can replace a newer one. Receipt order cannot establish which
PC observed the timer first.

**Other follow-ups.** Verify positive `C_Spell` fallback readings in game when the trade
clock is missing or zero. A previously observed available charge still requires the trade
API. Character-name aliases with an unverified suffix can still select the current name.
Use a registered character ID for an unambiguous selection.

### Cooldown cost over 13 pulls

The heavy replay in `tests/check-helper-cost.mjs` adds one real addon log record to the initial
synthetic batch and replays the entire session with released helpers 0.4.25 and 0.4.31. Each
subsequent snapshot repeats the recipe dictionary. These are additional bytes above the same
heavy session including gear advice, measured locally with 0.4.31.

| Synthetic cooldown capture | Socket bytes over 13 pulls | Warm HTTP bytes | Cold HTTP bytes | Extra HTTP requests |
|---|---:|---:|---:|---:|
| Ordinary | 15,119 | 3,645 | 4,530 | 0 |
| 128 multilingual rows, 16,288 encoded bytes | 214,617 | 21,209 | 39,544 | 0 |

The largest measured socket message was 144,240 bytes. The 16 KiB per-record limit does
not reserve space in the aggregate upload. A nearly full document can still exceed the 1 MiB
socket limit. The self-hosted Worker returns HTTP 413 for a `/live` body above 4 MiB.

## In-game gear advice

DungeonsForeverGear 2.0.3 loads on demand. Opening its gear panel can trigger the first capture.
ForeverLink reads the active talent group's strongest tree, the matching entry in
`DF_NS.BisModule.TreeSpecMap`, and only that build in `DF_NS.BisRank`. It reads `GearSrc` for
at most five distinct ranked IDs in each of 15 slots, one slot per timer callback. It never
loads the module itself. A build with no spent points has no recommendation. No catalog is bundled.

The standalone `!FLK2:gearAdvice` record uses the same padded profession, JSON chunks and replacement
rules. It needs a separate prefix because 0.4.35 and 0.4.36 discard every `!FLK1:` key and have
no native gear advice field. Each row is an item ID, rank and optional source label (64 UTF-8 bytes).
Unchanged results are suppressed in the session. Losing the build clears the previous record.
The Worker projects the shortlist into the character's live sections and uses it only without
a helper catalog. It provides no item-level or required-level verification. Self-hosted Workers
before 0.4.10 can show this additional reserved profession, as described below.

The heavy fixture adds 75 synthetic recommendations to the original measurements below.
One write cost 4,198 log bytes (7 recipe rows, 5 lines, 8 KiB encoded cap), bringing the carrier
to 29,611 bytes. The 0.4.25 and 0.4.31 replays still made 14 requests. Gear added roughly 8.6–8.9 kB
warm or 12.6–12.9 kB cold and 54,964 bytes over 13 equivalent socket pulls. The log and HTTP
limits include gear. The test enforces the original 352 KiB socket budget separately and allows
56 KiB for the additional repeated gear record. These are local synthetic measurements.

## Original carrier cost and coverage before gear advice

Run `node tests/check-helper-cost.mjs` with Node 22. The Lua harness uses 120 occupied bag slots,
882 occupied bank slots, 19 worn items, 11 carried gear items and 30 stored gear items. It supplies
40 open achievements and 130 Legacy challenges with three criteria each, all 569 overlays in 44 zones,
25 learned flight nodes, 15 purchases and 15 sales. Login includes opening the bank and Alchemy once.
Ten subsequent changes increment a single stack, then two auction house visits open and close the
house without requesting a market scan. The fixture is synthetic.

### Log volume and decisions

Bytes count UTF-8 FLK1 records with one LF each. The initial carrier is commit `2aecbf3`.
The cap column bounds the serialized recipe body per update, before log framing.
Each kept key was written once. Only the original bags key was written eleven times.

| Key | Initial bytes | Revised bytes | Recipe rows | Cap KiB | Reason |
|---|---:|---:|---:|---:|---|
| travel | 1,368 | 1,477 | 3 | 8 | Keep flight nodes and owned travel options. A flight map visit can be rare. |
| player | 124 | 233 | 1 | 1 | Keep only the current owner's name for older identity filters. |
| achievements | 12,856 | 6,868 | 12 | 32 | Keep open criteria as positional rows. Unchanged captures are suppressed across reloads. |
| meta | 161 | 272 | 1 | 1 | Keep hearth readiness and remaining seconds. |
| legacy | 140 | 249 | 1 | 1 | Keep the three currency totals needed to explain spending. |
| exploration | 5,358 | 2,228 | 4 | 8 | Keep every zone. Encode sorted overlay IDs as differences. |
| legacyChallenges | 35,426 | 11,539 | 22 | 16 | Keep completion and criterion progress. Positional rows remove repeated keys. |
| auctionResults | 5,515 | 1,509 | 3 | 8 | Keep status, price paid, delivery time and pending deposits. Match item ID and timestamp to native rows. |
| auctionPending | 364 | 465 | 1 | 4 | Keep small outstanding-sale evidence for pre-23 helpers. |
| stats | 132 | 242 | 1 | 1 | Keep the ranged hit modifier missing before 24. |
| hello | 3,432 | 331 | 1 | 1 | Keep API diagnostics as one bit per sorted allowlisted name. |
| bags | 81,367 | 0 | 0 | 0 | Drop duplicate gear and item names. Each stack change rewrote 7,397 bytes. |
| bank | 7,166 | 0 | 0 | 0 | Drop duplicate gear. The cached copy traveled in every later full upload. |
| equip | 4,027 | 0 | 0 | 0 | Drop duplicate equipment details. Durability refreshes could resend all slots. |
| **Total** | **157,436** | **25,413** | **50** | **81** | **No extra records on the ten stack changes or two house visits.** |

The revised session contains 212,052 FLK1 bytes including native records. The 36 carrier lines would
occupy 26,673 bytes with the fixture's General.log timestamp, Lua prefix and CRLF. Game-generated
headers vary. Existing padding bursts are shared with native records and excluded from both counts.

All native collectors remain enabled. Helpers 10–29 still lose bag item names, 10–23 lose carried
and bank gear details and equipped stats, suffix names and set details, and 10–12 also lose equipped
item level. IDs and counts still pass. These are the only inventory exceptions in the replay test.

### Account budget

The historical comparison below used 360 uploads and 16,777,216 bytes per UTC day.
The ordinary account limits are 8,192 uploads and 448 MiB per UTC day. The server charges
the WebSocket message or HTTP body received. The 0.4.44 helper separately counts successful
live, combat and market HTTP bodies. It still slows at 6 MiB and stops at 12 MiB.
The [eight-hour control](DIRECTORY.md#eight-hour-upload-replay-and-cost-estimate) runs the tagged
uploader with interval hints and checkpoint receipts alone. The [sixteen-hour replay](#sixteen-hour-replay)
also exercises Cloud pacing. Both v0.4.36 and v0.4.44 need the active interval
for prompt market updates and a checkpoint flag only on full checkpoints. Changed market selections
can resend a whole scan every minute, even when the scan itself is unchanged.

The historical carrier test advances the helper clock by 600 seconds per batch and intercepts the actual released
CloudUploader PUTs. Each HTTP run made 13 live uploads and one market upload, **14/360 (3.89%)**
with and without the carrier. Warm runs start with gzip enabled. Cold runs negotiate gzip after
the first PUT. The comparison removes only reserved log records from the same session.

| Helper | Transport | Native bytes | Initial bytes | Revised bytes | Extra vs native | Revised share of daily bytes |
|---|---|---:|---:|---:|---:|---:|
| 0.4.25 | Warm HTTP | 95,637 | 216,748 | 148,141 | 52,504 | 0.88% |
| 0.4.31 | Warm HTTP | 171,282 | 290,761 | 223,577 | 52,295 | 1.33% |
| 0.4.25 | Cold HTTP | 131,106 | 323,697 | 206,058 | 74,952 | 1.23% |
| 0.4.31 | Cold HTTP | 248,546 | 439,631 | 323,306 | 74,760 | 1.93% |
| 0.4.25 | 13 equivalent socket pulls | 554,081 | 1,604,208 | 898,399 | 344,318 | 5.35% |
| 0.4.31 | 13 equivalent socket pulls | 1,173,063 | 2,223,190 | 1,517,381 | 344,318 | 9.04% |

Socket rows model the released `live_socket.py` UTF-8 JSON envelope for the same 13 documents
(13/360 requests). Pulls depend on questions. They are a separate scenario and exclude market PUTs.
The carrier costs 26,486 bytes per heavy pull, so repeated questions can still matter. Session totals
exclude retries, unrelated account traffic, shutdown and full-market scans. They are not a daily guarantee.
The regression limits are 32 KiB of extra log records, 64 KiB of warm or 96 KiB of cold HTTP overhead
and 352 KiB across 13 equivalent pulls, with no extra HTTP requests in this fixture.

### Released parsers and self-hosted Workers

Every tagged helper from 0.4.2 through 0.4.34 was replayed against the heavy log. All 11 reserved
professions and the ordinary Alchemy recipe matched the original Lua payloads field for field.
The regression test repeats this comparison on the pinned versions above.

| Helpers tested individually (0.4 suffix) | Profession and row name limit | Row, profession and aggregate recipe limits | Heavy result |
|---|---|---|---|
| 2, 3, 4, 5, 6, 7, 8, 9 | No recipe-specific text filter | No separate count or byte cap | 50/50 carrier rows |
| 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22 | 512 characters each | No separate count or byte cap | 50/50 carrier rows |
| 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34 | 512 characters each | No separate count or byte cap | 50/50 carrier rows |

All use at most 768 parts of 1,600 characters per non-scan record and an 8 MiB assembly buffer.
The largest heavy supplement used 14 parts and 22 recipe rows. The longest row name was 500 UTF-8
bytes. The entire 0.4.25 recipes dictionary including Alchemy and capture metadata serialized to
26,774 bytes in compact HTTP JSON. The largest allowed carrier body is 32 KiB, at most 42 normal
log parts even with UTF-8 boundaries.
Above a key's budget, the addon replaces the old supplement with a small unavailable marker or
`openTruncated` for achievements. This avoids publishing a partial list as complete. Native data
remains available to helpers that understand it. The overflow test exercises eight criteria per challenge.

The reserved key is padded to 121 ASCII characters. **Workers 0.4.10–0.4.34** filter keys longer than
120 on ingestion. Replaying the heavy upload against each released schema left only Alchemy.
**Workers 0.4.2–0.4.9** store the unprojected dictionary and enumerate every profession in
`live-tools.mjs`. Each released professions query showed Alchemy plus 11 synthetic entries with
encoded recipe names. No nonempty profession key usable across those helpers is hidden there.
Self-hosters with that pairing need a newer Worker to hide the entries. Helpers 0.4.35+ omit
the original `!FLK1:` records even when paired with an early Worker.
