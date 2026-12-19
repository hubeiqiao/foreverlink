# Addon compatibility with installed helpers

The upload protocol floor (H_min) is **v0.4.2**, the earliest public `v0.4.*` tag. Its root-level
`live.py:747–777` sends version 1 live and market documents by bearer-authenticated PUT to
`/live` and `/live/market`. **v0.4.4** is the first packaged Cloud mode (`companion/live.py:784`).
The two earlier tags support a configured Worker origin and token but have no Cloud setup UI.
Cloud accepts the original workers.dev origin (`server/deploy.mjs`), checks the token and request
(`cloud/worker.mjs`), and calls `normalizeUpload` from `cloud/account.mjs`. The live gate in
`server/worker.mjs:77–84` checks document version 1, generation and character shape. Helper versions
in `server/live-tools.mjs` drive update hints only.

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
| 31 | `achievements.open`, category, progress, unfinished criteria, both truncation flags | Yes | No | No | Yes | Old projections retain completed/total/points only. |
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

`node tests/check-old-helpers.mjs` replays the Lua harness through pinned releases 2, 4, 10, 25, 31,
32, 34, 35, 36 and the working helper. It compares Worker output with native observations before projection.
A shallow checkout needs access to the public pinned commits. `tests/check-cloud.mjs` also reads the
flight map back from the hosted Worker fixture through the existing character travel query.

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
The [eight-hour replay](DIRECTORY.md#eight-hour-upload-replay-and-cost-estimate) runs the tagged
uploader with current server hints and receipts. Both v0.4.36 and v0.4.44 need the active interval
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
