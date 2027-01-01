# Code signing policy

Windows releases are not digitally signed. Check a download with the [checksum and build attestation](WINDOWS.md). The rules below apply once releases can be signed.

## What will be signed

Only `ForeverLinkSetup.exe`, built by [GitHub Actions](../.github/workflows/helper.yml) from a version tag in this repository. Builds made on a personal computer are never signed or published. The product name is always `ForeverLink`, and the file and product versions name the release that built the file. Later addon-only releases carry the same file.

## Team roles

- Committers and reviewers: [Joe Hu](https://github.com/hubeiqiao)
- Approvers: [Joe Hu](https://github.com/hubeiqiao)

Changes from anyone else are reviewed in a pull request before they are merged. Every signing request will be approved by hand.

## Privacy

The desktop app sends your character data to ForeverLink Cloud, or to your own server if you host one, so the AI apps you connect can read it. Read the [privacy policy](https://mcp.wowforeverlink.com/privacy) ([中文](https://wowforeverlink.com/zh/privacy)). Setup shows this before it installs anything. `ForeverLinkSetup.exe --addon-only` installs the addon without the desktop app, and nothing is sent.

## Uninstall

See [Uninstall](WINDOWS.md#uninstall).

## Report a problem

If a downloaded file looks wrong, follow the [security policy](../SECURITY.md) or write to support@wowforeverlink.com.
