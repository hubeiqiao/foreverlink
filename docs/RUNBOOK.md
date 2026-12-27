# ForeverLink Cloud operations

## Detect

Assign a primary operator and a backup. Keep paging and the public status page outside the serving Cloudflare account.

- Every minute check the site, OAuth discovery, `/healthz` and `/readyz` from mainland China and a second region. Health checks routing and the Worker. Readiness checks the signing configuration, the enable switch and one storage read in each Durable Object class within 1.2 seconds.
- Every five minutes run `tools/probe.mjs` on an external host, rotating through three dedicated synthetic accounts. Each account runs every 15 minutes and uses 192 of its 1,200 daily tool calls. Keep one scheduler per credential file. Pair each account with an approved test client and store its credentials in a private JSON file with `origin`, `uploadToken`, `clientId`, `refreshToken`, and `clientSecret` if applicable. Set `clientSecretPost: true` for that OAuth method. Set `FOREVERLINK_PROBE_CONFIG` to the file path. Keep the file outside the checkout with owner-only access. The probe refreshes OAuth, atomically saves the successor refresh token, writes a random repair cost, and verifies the exact cost and the capture age through MCP. A stale lock after a killed probe can be removed after confirming that no probe process is running.
- Download both helpers using GET and check the content type, length, `X-ForeverLink-Release` and `X-ForeverLink-SHA256`. Verify a complete download against its digest and GitHub provenance. A 503 from this route means no verified asset can be served.
- Page after two consecutive probe failures or five minutes above 2% unexpected failures at a minimum of 20 requests. Count structured `tool_error` outcomes even when MCP returns HTTP 200. Chart quota reasons, exception rates, CPU, Durable Object duration, SQLite rows and the last successful cron event. Alert on two missed hourly cron results or a stale reference-price result. Configure Workers Logs for the Cloud Worker with invocation logs and traces disabled. Preserve that setting across deployments and log drains.

## Contain

Record UTC, host, route, version ID, quota reason, SQL usage and the last successful synthetic probe. Review the legacy hostname separately. Under enrollment pressure, set `CLOUD_ENROLLMENT_PAUSED=1` first. Existing assistant grants and companion sessions continue. Set `CLOUD_UPLOADS_PAUSED=1` on the existing Cloud Worker when uploads are the problem. This pauses HTTP uploads and new sockets, and tool calls skip socket refresh while continuing to read saved captures. `CN_SYNC_PAUSED=1` is an emergency switch, off by default, that pauses syncing for characters on China realms only: uploads and sockets get 503 with a one-day Retry-After, saved data stays readable and tools say that syncing is paused. A helper that was refused waits out that day even if you turn the switch off sooner. Set `CLOUD_ENABLED=0` to pause data access, enrollment and new authorization. With the signing key in place, owner deletion and revocation remain available. Armory deletion receipts and scheduled retention remain available regardless of signing-key configuration. Clearing a registry pairing pointer can be retried after local erasure.

Use route-specific Cloudflare edge controls for rejected traffic and regular TLS enforcement for all hostnames. Keep the existing origin list, binding IDs, secrets and settings when applying a toggle. Test a saved read, an upload and deletion with dedicated synthetic accounts before announcing containment.

## Release and roll back

Export `PATH=/opt/homebrew/opt/node@22/bin:$PATH` in the same shell before running Node, npm or verification. Run `npm ci`, the offline checks, the synthetic measurement and a dry run using explicit settings. For hosted deploys the account ID and `CLOUD_ENABLED=0|1` are required. Deploy from a clean checkout with a successful GitHub CI run whose head SHA matches exactly.

```sh
export PATH=/opt/homebrew/opt/node@22/bin:$PATH
CLOUD_ENABLED=1 npm run deploy -- --cloud --dry-run
CLOUD_ENABLED=1 FOREVERLINK_STAGING_ORIGIN=https://staging.example.org \
  npm run deploy -- --staging --dry-run
```

Staging has its own Worker, Durable Object namespaces, rate-limit IDs and secrets. Configure a dedicated hostname and `CLOUD_STAGING_KEY`. Use the key only in the `X-ForeverLink-Staging-Key` header when creating synthetic accounts. Stage rejects Armory enrollment so its test account cannot reach a real character. Point the probe to staging and use synthetic snapshots, uploads, OAuth grants and deletion receipts. To test the Armory adapter and receipts, use the offline Armory fixture. Provision the staging secrets independently of production. Pass `--first-deploy` only when provisioning a new Worker. For emergency deployment, `--skip-ci-check` prints the unchecked SHA. It still requires a clean checkout.

Before deploying hosted code, archive the deployment record under `.wrangler/cloud/release-*.json` or `.wrangler/staging/release-*.json` in the restricted operations vault. It records active versions, traffic percentages, binding IDs, migration tag and quota settings. Keep the same account, namespace bindings, origin allowlist and signing keys for rollback. Serialize release activity through the operator or protected environment.

Hosted Durable Objects defer code updates for up to 900 seconds. Keep requests, stored state and RPCs compatible across adjacent versions. Hibernation allows an earlier switch with sockets attached. An object still active at the deadline can reset and lose its sockets. On staging, check a late upgrade against an in-flight question, a shared reconnect wait, a saved reply after timeout and a fresh identical retry. Allow the deferral window before treating a rollout as complete.

Prepare the compatible polling rollback from this revision with `CLOUD_LIVE_MODE=polling` and the same dry-run build steps. Its Worker rejects new socket upgrades and uses the configured HTTP upload cadence. Its readers accept both owner credential formats and recover captures from the previous live rows or the current checkpoint and durable delta. Use this compatible build if sockets need to be disabled. The unpatched public revision cannot read the versioned credentials or the latest split capture.

The offline rollback rehearsal in `tests/check-cloud.mjs` reopened the same SQLite storage in polling mode, confirmed capture age for old and current storage, accepted uploads bearing both owner token formats, renewed OAuth and used an Armory deletion receipt. On staging, repeat these checks and readiness after changing modes. Verify the recovered capture timestamp before submitting the next upload. To restore socket operation, clear `CLOUD_LIVE_MODE` and repeat the synthetic probe.

For helper releases, enable GitHub immutable releases and protect tags. If `companion/`, `installer/` or another input in `tools/helper-release.mjs` changed, set `data/helper-release.json` to the new tag. If not, leave it: the release then takes both helpers from the release named there, after checking checksum, manifest and attestation. A Microsoft Defender detection or a scan that cannot run stops the release. `attach-release` publishes both attested helpers, checksums, the manifest and the addon archive together, then verifies the published metadata. WoWInterface uploads after that job succeeds. Before switching the site's `/download/*` routes, verify the first immutable release, its manifest and both full downloads against the checksums and provenance. The site deploy also checks that the same immutable release serves both helper headers and the checksum file. Confirm a second pending release leaves the first version available.

## Rotate and recover

See [Security](../SECURITY.md) for planned signing-key rotation, immediate distrust after compromise, and verifying an owner’s saved upload credential. For one companion token, use `--rotate-cloud-token` and restart the companion. For a single assistant grant, revoke it in the client. Replacing the reviewer code only blocks future use of that code. Revoke existing test grants separately. Rotate deployment tokens separately from GitHub and marketplace publishing secrets.

## Daily quotas and owner allowances

Only MCP `tools/call` spends the 1,200-per-account question allowance. Other MCP methods share a separate allowance of 2,000 per account and 36,000 across the service, configured with `CLOUD_DAILY_PROTOCOL` and `CLOUD_GLOBAL_DAILY_PROTOCOL`. MCP notifications and methods ForeverLink does not implement (ChatGPT sends `server/discover` before every connection) are answered by the edge Worker after the token check and spend no allowance. Allowances are set per plan in `planAllowance` (`cloud/account.mjs`): free accounts also draw on the service-wide pools, while every other plan (the exempt accounts today, a paid plan later) is bounded only by its own allowance, so a busy free day never locks it out. A 429 or 503 quota refusal logs its lane. The service-wide question cap stays at 36,000 by default. All daily counters reset at midnight UTC. Usage recorded by an older build counts until the first reset after upgrading.

The optional Worker secret `CLOUD_EXEMPT_ACCOUNTS` takes a comma-separated list of ForeverLink Cloud account IDs. An unset or empty value grants no exemptions. Listed accounts have per-account floors of 5,000 questions, 16,384 uploads and 2 GiB of upload bytes. They bypass the service-wide free pools and keep the standard protocol and status allowances.

An ordinary account has 8,192 uploads, 448 MiB of wire bytes and 1,024 fallback checks per UTC day. Across all locations and upload paths, including socket replies, a per-account bucket refills 20 requests and 16 MiB per minute with burst capacity of 40 requests and 48 MiB. The edge also limits HTTP uploads to 20 per minute per account per location. A burst refusal returns a short retry delay. At midnight UTC the daily counters and unused reservations reset. The burst bucket retains its timestamp and remaining requests and bytes, then refills according to elapsed time.

The service reserves up to 300,000 uploads, 64 GiB and 120,000 status checks per day. These are abuse ceilings. Review platform request, CPU, duration and storage usage separately before increasing traffic. Preserve explicit environment overrides during deployment.

On the companion machine, `--cloud-account-id` reads the account ID from the saved upload credential locally. Pass the companion's private `forever.config.json` with `--config`. On macOS, the packaged helper keeps it in `~/Library/Application Support/ForeverLink`. On Windows, it uses `%LOCALAPPDATA%\ForeverLink`. Use a private shell with tracing disabled. To set a single owner directly without echoing the ID or credential, run the following from the checkout with the intended Worker's generated config.

```sh
set +x
export PATH=/opt/homebrew/opt/node@22/bin:$PATH
if flk_account_id="$(python3 companion/companion.py --config "/path/to/forever.config.json" --cloud-account-id)" &&
  [ -n "$flk_account_id" ]; then
  printf '%s' "$flk_account_id" | npx wrangler secret put CLOUD_EXEMPT_ACCOUNTS --config .wrangler/cloud/wrangler.json
fi
unset flk_account_id
```

`wrangler secret put` replaces the value and deploys a new Worker version immediately. Use the staging Wrangler config when setting a staging owner, and submit the full comma-separated list when updating several owners. Keep the list out of checked-in configuration and operational logs. [Cloudflare Workers secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

## Restore and honor deletion

Cloudflare SQLite point-in-time recovery is per Durable Object. A code rollback changes the Worker version and routes. It leaves storage changes committed by the previous code in place.

1. Confirm the available recovery window, take an object bookmark before a data-changing release, and rehearse a restore in staging. Obtain authorization for any production restore. Keep a restricted ledger of verified account deletions and grant revocations for the confirmed recovery window, with IDs and timestamps only. Never copy receipt values or token bodies into the ledger.
2. Keep data activity paused. Locate the affected object and recovery point using Cloudflare’s documented bookmark API. Preserve the pre-restore point. Select the target bookmark with `onNextSessionRestoreBookmark()` through an operator-reviewed temporary maintenance entry that targets only the affected object. Reconnect and confirm the restore before continuing. Leave the registry untouched unless it needs its own separately reviewed restore.
3. Reconcile account records, pending codes, browser links, OAuth grants, alarms and the deletion ledger before reopening. Reapply all later erasures and revocations to the relevant objects and verify credentials fail. Restore and erasure authority come from the operator’s ledger and owner proof. Never infer account ownership from public character data.
4. Keep companion deletion and Armory receipt deletion available throughout recovery. If cloud authentication is quarantined, enable verified owner recovery temporarily or complete Armory receipt erasure directly. Record completed and pending erasures, retry failed storage operations, and verify the synthetic account’s read grant and receipt no longer work. Keep the service paused for any object whose deletion or access state is uncertain.
5. Verify readiness, a synthetic upload, MCP value and age, an OAuth refresh, a poll with uploads paused, deletion, and the next retention alarm before reopening. Review usage against the last known good day. Retire temporary maintenance code.

Cloudflare API reference for backup and recovery: [SQLite-backed Durable Object storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).

## Owner checklist

- Verify the Workers plan and review quota overrides against the account-wide caps. The default pools can exceed the Free plan. Set usage notifications at 50%, 75% and 90% where supported, or page from external monitoring. Inspect actual rows, invocation CPU and duration in a two-hour synthetic pilot with idle time, a blocked socket and a reconnect.
- Protect Cloudflare, GitHub, registrar and distribution access with phishing-resistant 2FA. Scope deploy and publishing credentials separately. Verify certificates, DNSSEC/registrar DS, usable CAAs, HTTP redirects and HSTS on apex, www, MCP, demo and legacy hostname.
- Configure Turnstile on every active authorization hostname. Set its site key and secret, and rehearse `CLOUD_ENROLLMENT_CHALLENGE=1` on synthetic enrollment. Challenge interactive traffic during pressure while allowing supported OAuth machine registration. Use WAF rate rules for enrollment, OAuth, MCP, uploads/socket handshakes, public demo and site routes on the appropriate hosts. Check equivalent protection for any reachable `workers.dev` hostname.
- Confirm private responses always bypass cache rules. Rehearse the settings with ChatGPT's exact callback and a supported desktop callback. Validate Chrome confirmation, helper download availability and both packaged assistants on their target OS.
- Verify support mailbox delivery and response on a synthetic enrollment, owner-authorized receipt deletion, expiry alarms, and the per-object restore/deletion sequence. Keep status monitoring and paging independent of the hosted account.

## 中文摘要

每分钟从中国大陆和另一个地区检查网站、OAuth、`/healthz` 和 `/readyz`。每五分钟运行一次端到端探针，轮流使用三个合成测试账号，每个账号每十五分钟运行一次，核对工具读回的数值和时间。免费额度紧张时先设置 `CLOUD_ENROLLMENT_PAUSED=1` 暂缓注册，保留已连接用户的服务。出现上传故障时设置 `CLOUD_UPLOADS_PAUSED=1`，保留已保存数据的读取。全面停用设为 `CLOUD_ENABLED=0`，保留删除和撤销入口。先在独立的 staging Worker 验证，再用对应 Git SHA 的绿色 CI 发布。发生故障时，核对可兼容的版本和存储恢复点，逐个对象恢复，并在重开前重放恢复点之后的删除和撤销记录。英雄榜用户用注册时的凭证删除账号；伴侣程序用户用原配置中的凭证删除或验证所有权。
