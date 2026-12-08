# ForeverLink output and invariant checks

Part D uses the invariant report on `f297ec2` and the companion on `7142b6e` as its audit and performance baselines, respectively. All checks here use synthetic game data.

## Output contract

`character` with `view: "sources"` describes the owner, capture sources and the eight advertised tools. The previous 27 tool names still resolve to the same operations for one release. Both `character` and `professions` keep their prior behavior when called without a view.

Each object in a tool result has `src` and `as_of`. Array primitives use the source and timestamp of their containing object. A result can combine observations. Its `evidence` array records the contributing feeds and capture times, and nested rows use a more specific source or timestamp when the query supplies one. Unknowns use `null` and carry `why` at the containing object, including missing timestamps. Generated properties verify the envelope, coverage and selected calculations. The facts still depend on the feeds' scope and correctness.

The serialized MCP tool reply is capped at 48 KiB, including both structured and text copies and room for the RPC wrapper. Oversized lists and maps produce an explicit `page` warning. Top-level list slices can continue with `offset`. For a large character request, select a narrower `section`. Nested maps and strings can be truncated without a nested continuation cursor.

`character` detail includes bank inventory. Request `section: "bank"` or `section: "bags"` for a list of up to 24 distinct items ordered by ID. The section records `count`, `truncated`, `src` and `as_of`. Pass its `nextOffset` as `offset` to continue. `lang: "zh"` uses available Chinese names.

## Audit counterexamples

The table accounts for all 47 `COUNTEREXAMPLE` rows. The first five rows cover the priority boundaries. A boundary may also appear later where other consumers needed a fix.

| Audit IDs | Corrected behavior and local evidence |
|---|---|
| I05 | The addon and companion exclude peer-bearing objective text and exception strings. Macros carry resolved numeric spell references and unresolved counts. The property intercepts the actual serialized upload and searches it for a generated peer identifier. |
| I01, I02, I04, I10, I11, I13, F16 | One owner is selected before projecting state. Live and saved producers normalize Unicode owner keys. Player identity fields are stripped from the upload. Ambiguous self-loot templates are ignored. Tagged saved data cannot activate an older player. The last bank capture stays scoped to its owner across sessions. Configuration uses an allowlist. |
| A08, A11, F13, T07 | The Durable Object commits one quest-and-gear generation, including omitted gear. Stale writes fail before replacing newer data. Per-section ordering also covers recipes and availability. Receipts are written after success, scoped to destination and content. Cash and equipment use the selected account's clock. |
| F01, F07, F09, F10, F11, F12, F18 | Truncated SavedVariables or missing quest shards preserve the prior complete publication. The tail follows open handles, detects file replacement and changed prefixes, and continues after permanent NUL gaps. Padding is recognized as framing. Multipart keys, queues and lifetime are bounded, and malformed caches are discarded or filtered. |
| T15, T18, T22 | Crafting counts reagents in the most recent observed bags and bank. Negative quest-giver evidence requires a complete observation at the current level for every giver. Every required material is evaluated before the display cap. |
| A07, A16, A17 | Unsupported upload shapes return 400. The lockfile identifies the same pinned OAuth provider. The local integration test exercises the eight-name catalog and legacy calls. |
| F02, F05, F06 | Distinct supported Lua keys survive parsing and unsupported boolean keys are rejected. Archivist decoding rejects extra compressed or decoded bytes. Overlapping stores count the maximum corroborated multiplicity across sources. |
| F14, F15, F17 | A newer unavailable record supersedes the old section. Replay is coalesced over the retained event window. Equal-time depth wins over reference-only observations. |
| G01, G02 | The harness covers the missing build and instance functions, and verifies that recipe enumeration pauses during combat and resumes afterward. |
| T01, T02, T03, T05, T06, T08, T09, T12, T14 | Unknown fields and times are explicit, cash and lot totals keep exact copper, incomplete ledger coverage leaves rates unavailable, future or millisecond heartbeat timestamps cannot make the feed live, and craftability requires observed stock, yield and binding facts. Seeded properties also check the reply byte budget. |
| T10, T13 | A full scan needs a known house observation or an explicit label. Conflicting visits stay unknown. Only the previous 59 UTC days and today enter the daily series. Preferred-item history grows to 512 IDs per house with an overflow count. |
| T19, T20, T27 | Restricted quests require known eligibility, traversal stays within 40 steps, and unsupported items, unknown faction and absent Questie history remain distinct from empty or known values. |

The scope guard covers exported fields and the observed peer-name leak. Engine-provided item, quest, NPC and encounter labels are retained as gameplay evidence. Same-inode rewrites that reproduce identical inspected bytes cannot be distinguished from uninterrupted appends. Combat, price and farm history remain bounded. Local tests cannot establish behavior for every client API, provider configuration or real market outcome.

## Verification

- `tests/property/test_invariants.py` generates owner/alt and Unicode records, physical log schedules, multipart replays, Lua truncation, archive images and duplicate transactions, failed upload receipts, partial quest shards and market history boundaries.
- `tests/property/mcp.mjs` walks every view and legacy equivalent with randomized or missing observations. It checks signed copper and exact lots, normalized timestamps, quest and reputation readiness, item and item-level unknowns, follow-up reward ranking, market depth, ledger coverage and large Unicode outputs.
- `tests/check-oauth.mjs` exercises the local consent and read/write roles, ingress validation, stale upload rejection, atomic gear replacement, and the existing large-scan migration and history bounds.
- `tests/eval/questions.json` contains 60 Chinese and English questions covering common player questions. The runner checks each question's tool calls and expected facts on a synthetic snapshot. A passing score measures whether the tools supplied those facts. It does not score generated prose or use real character outcomes.

## Local performance

The benchmark uses local `wrangler dev` with a separate storage directory for each checkout. It populates a 1,891,720-byte snapshot and a 3,960,600-byte quest and gear catalog. Each tool gets two warmup requests followed by 40 sequential loopback calls. Timings include HTTP and JSON processing and exclude upload and cold-start time. The candidate caches parsed documents per Durable Object instance, builds quest and gear indexes on upload and limits item pricing to the IDs a query actually needs.

Run `node tests/eval/run.mjs http://127.0.0.1:PORT` against fresh local storage for an HTTP eval. For the benchmark run `node tests/eval/latency.mjs http://127.0.0.1:PORT 40`. With `FOREVER_BENCH_ALIASES` set to the comma-separated baseline names, the candidate also measures the old operations. Use the synthetic bearer bindings in the runner and keep the development instance local.

| Metric | Before | After |
|---|---:|---:|
| Advertised tools | 27 | 8 |
| HTTP eval | 59/60 (98.3%) | 60/60 (100%) |
| Median across 27 comparable p50s | 19.87 ms | 1.01 ms |
| Median across 27 comparable p95s | 23.78 ms | 1.93 ms |

The comparable medians improved by 19.7× at p50 and 12.3× at p95. The measured end-to-end speedup fell short of 100×. The baseline missed the exact owned-auction lot total.

| Tool | Baseline p50 / p95 (ms) | Candidate p50 / p95 (ms) |
|---|---:|---:|
| `summary` | 8.80 / 10.04 | 1.01 / 1.98 |
| `character` | 13.23 / 14.41 | 1.66 / 2.33 |
| `price` | 8.55 / 9.72 | 0.86 / 1.20 |
| `live_status` | 8.43 / 9.72 | 0.93 / 1.12 |
| `quests` | 22.32 / 24.91 | 1.14 / 1.97 |
| `professions` | 8.74 / 9.73 | 1.06 / 1.31 |
| `dungeon_log` | 8.63 / 9.18 | 0.92 / 1.25 |
| `reputation` | 8.61 / 10.09 | 0.91 / 2.09 |
| `talents` | 8.61 / 9.62 | 0.91 / 1.19 |
| `vendor_flips` | 59.30 / 71.70 | 0.95 / 1.70 |
| `my_auctions` | 19.87 / 28.24 | 1.07 / 1.60 |
| `price_history` | 38.12 / 44.20 | 1.01 / 1.56 |
| `craft_plan` | 32.41 / 39.59 | 1.26 / 2.10 |
| `quest_chain` | 26.55 / 36.46 | 1.64 / 1.97 |
| `gear_upgrades` | 42.98 / 55.40 | 4.87 / 6.50 |
| `upgrade_per_gold` | 49.41 / 68.15 | 1.72 / 2.22 |
| `net_worth` | 20.19 / 23.78 | 0.95 / 1.22 |
| `income` | 8.92 / 10.26 | 0.98 / 2.21 |
| `attunements` | 8.82 / 9.55 | 0.88 / 1.05 |
| `reputation_plan` | 42.52 / 58.45 | 1.68 / 3.11 |
| `next_steps` | 67.03 / 84.22 | 10.29 / 11.37 |
| `farm_report` | 63.32 / 88.17 | 1.76 / 3.01 |
| `whoami` | 33.52 / 40.58 | 1.25 / 1.55 |
| `loadout_audit` | 8.80 / 10.27 | 0.98 / 1.51 |
| `raid_ready` | 52.75 / 62.09 | 1.28 / 1.93 |
| `my_combat` | 9.00 / 10.27 | 0.87 / 1.98 |
| `pvp_status` | 8.85 / 10.00 | 0.79 / 0.96 |
| `journal` | — | 1.06 / 1.42 |
| `equipment` | — | 4.68 / 6.09 |
| `economy` | — | 0.97 / 1.37 |
| `activity` | — | 1.88 / 2.58 |
| `readiness` | — | 1.36 / 2.13 |
| `combat` | — | 1.00 / 1.40 |
