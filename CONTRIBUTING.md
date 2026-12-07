# Contributing to ForeverLink

Use synthetic game logs and SavedVariables in tests. Scrub issue reports and example configurations of credentials, account and character information. Keep changes to shared queries independent of transport. Use installable Forever-compatible addons for parser changes and include a short fixture showing the exact field layout.

Use Node.js 22.12+, Python 3.10+, and LuaJIT. Install the pinned Node packages with `npm ci`. For the CBOR tests install the optional Python dependency with `python3 -m pip install -r requirements.txt`.

GitHub Actions runs the offline Node checks, both Python unittest commands and the LuaJIT addon harness. The commands below also cover the synthetic live fixture, tool evaluation and a local Worker build.

```sh
luajit tests/addon_harness.lua addon/ForeverLink/ForeverLink.lua
python3 -m unittest discover -s tests
python3 -m unittest tests/property/test_invariants.py
python3 tests/make_live_fixture.py /tmp/forever-synthetic-live.json
node check.mjs
for check in tests/check-*.mjs; do
  case "$check" in
    */check-live.mjs) node "$check" /tmp/forever-synthetic-live.json ;;
    *) node "$check" ;;
  esac
done
node tests/property/mcp.mjs
node tests/eval/run.mjs
npm run deploy -- --dry-run
node check-oauth.mjs .wrangler/dry-run/oauth.js
```

Check that new results ground estimates and identify missing observations. Before changing add-on coverage, update the source table. Keep new Wrangler or autostart tests local and use disposable state.

Addon releases are tag-driven. See [CURSEFORGE.md](docs/CURSEFORGE.md).
