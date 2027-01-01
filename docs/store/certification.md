# Notes for certification

Both texts go into **Submission options**. Only Microsoft's reviewers see them. Replace `<REVIEW CODE>` and `<DATE>` there, and never in this public repository.

## Why the app needs runFullTrust

> ForeverLink is a classic desktop (Win32) program, packaged as MSIX. It needs runFullTrust to run as a normal desktop process with the rights of the signed-in user. It uses this for:
>
> 1. Reading the files that World of Warcraft: Forever writes in the game folder the user chose: saved addon data and game logs. That folder is usually under Program Files (x86), and its files change while the game runs.
> 2. Copying our own addon into the game's Interface\AddOns folder during setup.
> 3. Seeing whether the game is running, so that the app reads during play and rests otherwise.
> 4. Running in the background after sign-in, through the startup task in the manifest. The user can turn it off in Settings > Apps > Startup.
> 5. Serving its own home page on 127.0.0.1, which opens in a Microsoft Edge app window or the default browser.
>
> The app does not ask for administrator rights. It installs no driver or service. It does not read or change the game's memory, inject code, or send keys or clicks to the game. It downloads no program code; the Store delivers all updates.

## Notes for the reviewer

> Submitted <DATE>. Thank you for testing ForeverLink.
>
> ForeverLink reads a World of Warcraft: Forever character and lets the user's own AI app, such as ChatGPT, answer questions about it. The description names the game as a requirement. You do not need the game or a game account for these tests, and the app has no sign-up.
>
> PART 1: THE APP, WITHOUT THE GAME
> 1. In File Explorer, create these folders: C:\ForeverLinkTest\World of Warcraft\_forever_\Interface\AddOns
> 2. Open ForeverLink from the Start menu. Click Choose folder and pick C:\ForeverLinkTest\World of Warcraft
> 3. Click Agree and install. The addon appears in the AddOns folder you created.
> 4. Click Open ForeverLink. The home page opens and asks you to log in to the game, because this folder has no character yet. The Addons and Help tabs and the globe (English and Chinese) work.
> 5. ForeverLink keeps running in the background and starts at sign-in. Settings > Apps > Startup turns that off. Uninstall it in Settings > Apps.
>
> PART 2: THE ANSWERS, WITH A SAMPLE CHARACTER
> This uses a made-up level 60 Hunter in our live service. You need a ChatGPT account that can add apps.
> 1. In ChatGPT, open the plugin directory, search for ForeverLink and choose Connect.
> 2. On the ForeverLink page, enter the code <REVIEW CODE>, select Continue, then Allow read access. You can use the code more than once.
> 3. Ask: "Show my ForeverLink character", "Which quests can I turn in?" or "Am I ready for Onyxia's Lair?"
>
> GOOD TO KNOW
> - The app contains no AI model and creates no AI content. The user's AI app writes the answers, outside ForeverLink.
> - For characters in China, the names and combat numbers of other players are not stored.
> - An update is installed when the user has signed out or restarted, because the app runs in the background.
> - Our service must be online: mcp.wowforeverlink.com.
> Questions: support@wowforeverlink.com

## What Microsoft asks for

- **The product must be testable** (10.3). Where a login is needed, the notes must give a working demo account (10.3.1), and the server must work during the review (10.3.2).
- **Required other software** must be named at the beginning of the description (10.2.4). Ours is the first sentence.
- **Restricted capabilities** need a reason for each one in the submission. The approval usually holds for later updates.

## How a reviewer sees the app work

Both parts above use what exists. Part 1 was checked from the source code: setup accepts the empty folders and installs the addon. Walk through both parts once with the Store package before submitting. Part 2 needs the review account and a reviewer code, see [SUBMISSION-PACKET.md](../SUBMISSION-PACKET.md#reviewer-access). `CLOUD_REVIEW_CODE_2` gives Microsoft a code of its own.

The gap: in part 1 the home page shows no character.

**Proposal, not built: a sample game folder.** A small ZIP on our website with a made-up character, which the reviewer unpacks and chooses in step 2. The home page then shows the character and its sync times, and the reviewer's own AI app can read it. `tests/make_wow_fixture.py` already writes such a folder. Cost: a richer sample than that fixture, a build step, a static file on the website and a test. It is small, changes nothing in the app, and needs no paid service. It is worth building if Microsoft answers that it could not test the app.
