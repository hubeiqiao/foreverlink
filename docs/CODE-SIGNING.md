# Code signing policy

ForeverLink is applying for free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org). Current Windows releases are not signed yet. Until they are, check a download with the [checksum and build attestation](WINDOWS.md).

## What is signed

Only `ForeverLinkSetup.exe`, built by [GitHub Actions](../.github/workflows/helper.yml) from a version tag in this repository. Builds made on a personal computer are never signed or published. The product name is always `ForeverLink`, and the file and product versions match the release tag.

## Team roles

- Committers and reviewers: [Joe Hu](https://github.com/hubeiqiao)
- Approvers: [Joe Hu](https://github.com/hubeiqiao)

Changes from anyone else are reviewed in a pull request before they are merged. Every signing request is approved by hand.

## Privacy

The helper sends your character data to ForeverLink Cloud, or to your own server if you host one, so the AI apps you connect can read it. Read the [privacy policy](https://mcp.wowforeverlink.com/privacy) ([中文](https://wowforeverlink.com/zh/privacy)). Setup shows this before it installs anything. `ForeverLinkSetup.exe --addon-only` installs the addon without the helper, and nothing is sent.

## Uninstall

See [Uninstall](WINDOWS.md#uninstall).

## Report a problem

If a signed file looks wrong, follow the [security policy](../SECURITY.md) or write to support@wowforeverlink.com. You can also report it to support@signpath.io.
