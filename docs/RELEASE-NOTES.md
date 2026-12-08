# Release notes

## Repository layout update

- Companion scripts moved to `companion/`, JavaScript entry points to `server/`, and example configs to `examples/`. The root Windows launcher and npm commands still work.
- Existing installs keep their root config, state and upload receipts. Reinstall startup with `python3 companion/launch_agent.py --install` (use `python` on Windows), retaining any previous `--local` and `--config` arguments. Update any MCP client command that points to the old root script. See the [migration guide](MIGRATION.md#update-an-existing-checkout-after-the-directory-reorganization) for the Wrangler path and verification steps.
