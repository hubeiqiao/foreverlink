# Privacy, age rating and declarations

Facts from our code and the [privacy policy](https://mcp.wowforeverlink.com/privacy) ([中文](https://wowforeverlink.com/zh/privacy)) of January 1, 2027. The owner confirms every answer before submitting.

## Privacy

| Question | Answer | Why |
| --- | --- | --- |
| Does the app access, collect or transmit personal information? | Yes | It sends the character's name and game data to ForeverLink Cloud |
| Privacy policy | `https://mcp.wowforeverlink.com/privacy` | Setup and the home page link to it too |
| Website | `https://wowforeverlink.com` | |
| Support | `support@wowforeverlink.com` | |

- **Sent:** the chosen character's name, gear, bags, quests, professions, gold, auction observations, play history and combat summaries. Also app, addon and game versions, times and read errors.
- **Not sent:** raw logs, raw save files, macro text, the full list of installed addons, and other players' IDs.
- **No sign-up:** no email address, password or Blizzard login. Accounts have a random ID.
- **Other players:** boss fights include the names and combat numbers of the player's own group, kept for 14 days in that player's account only. Not stored for China, or while the region is unknown. The player can turn combat logging off in the addon.
- **Who receives it:** Cloudflare hosts the service. The AI app that the player connects receives the results it asks for. Nothing is sold or used for advertising.
- **Consent:** setup says what is sent, next to the button "Agree and install". Each AI app needs "Allow read access".
- **Control:** the home page disconnects AI apps and deletes the cloud account. An account without uploads is deleted after 90 days.
- **Transport:** HTTPS only. The service stores tokens and pairing codes as hashes.

### To decide: names of other players

Policy 10.5.3 asks for written consent before the app publishes a person's information to an outside service when that person is not its customer. We store names of group members without asking them. The names are in-game character names, never public, and only the player's own AI app can read them. Whether Microsoft counts that as publishing personal information is not clear from the text. The owner can submit as it is and explain it, ask Microsoft first, or have the Store build leave other players' names out, as it already happens for China. The last one needs new code.

## Age rating (IARC)

Microsoft does not publish the questions. They depend on the category chosen first. Choose the one for utilities or other apps, not games.

| Topic | Fact |
| --- | --- |
| Violence | No scenes. The app shows words such as "Combat" and "Deaths", numbers, and small painted icons such as crossed swords |
| Sex, nudity, strong language, drugs, alcohol, tobacco | None made by us. Item names come from the game, and some are drinks |
| Gambling, real or simulated | None |
| Purchases | None in the app. Everything is free |
| Users talk to each other or share content | No |
| Shares the user's location | No. It sends the character's place in the game world, never the device's |
| Shares personal information with third parties | Yes, with the AI app that the user connects and allows |
| Open internet access | The app opens links in the default browser. It has no browser of its own |
| AI content | The app makes none. The user's AI app writes its answers outside ForeverLink |
| Smallest age in our terms | 13 |

## Properties and declarations

| Field | Suggestion | Why |
| --- | --- | --- |
| Category | Utilities & tools | The app is not a game. Games have extra rules (10.8.1, 10.13) |
| Purchases outside the Microsoft Store | To confirm | The app sells nothing. "Support us" on the home page opens our website, which offers a voluntary donation through Stripe. It unlocks nothing (10.8.2) |
| Generative AI features | No | The app contains no model and shows no AI answers. The description says that the user's AI app writes them |
| Tested for accessibility | No | Not tested with a screen reader or high contrast |
| Install on other drives | Yes, the default | |
| Include app data in OneDrive backups | No | The settings hold the key that uploads to the player's account |
| Pen input | No | |
| Account type | Company | 10.14. Publisher: Just Joe Technologies Inc. |
