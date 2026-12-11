# ForeverLink

ForeverLink connects your AI assistant to your own World of Warcraft Forever character. This plugin adds the ForeverLink connector and skills that review your own fights against your class and spec, review your whole party or raid on one boss, plan auction house sales by how fast items sell, and check raid readiness.

## Use it

1. Install the ForeverLink helper from https://wowforeverlink.com and approve your character on the ForeverLink Pairing page.
2. In ChatGPT on the web, use a paid plan and choose **Plugins** → **Add** → **Add custom MCP server**. Name it `ForeverLink`, paste `https://mcp.wowforeverlink.com/mcp`, select **OAuth**, then select **Create**, **Install** if prompted, and **Connect**. In Claude, upload this plugin and connect ForeverLink.
3. On the ForeverLink consent page, select **Approve on this computer**. On the local page, select **Allow and connect**. Return to the consent page and select **Connect**.
4. Ask, for example, "Review my last boss fight" or "Am I ready for Onyxia's Lair?".

Using the ChatGPT desktop app? You can upload [ForeverLink-plugin.zip](https://wowforeverlink.com/download/plugin) instead.

## Data

The connector reads your character's captures from https://mcp.wowforeverlink.com over a read-only OAuth connection you approve. The plugin contains no keys or account details; every player downloads the same file. ForeverLink cannot change your character, post auctions or play the game. Privacy: https://mcp.wowforeverlink.com/privacy

Unofficial fan project, not affiliated with or endorsed by Blizzard Entertainment. MIT license.
