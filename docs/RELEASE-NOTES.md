# Release notes

You update the addon and the helper yourself. From helper 0.4.84, click **Update** on its home page. ForeverLink Cloud updates by itself, so what is listed under Cloud needs nothing from you.

## Cloud, January 2, 2027

- Without Questie, a quest answer no longer calls a quest ready to pick up or its chain one step long. It says the prerequisites are unknown, lists the quests you already have for that place with their levels, and tells you how to add Questie.
- 没装 Questie 时，任务回答不再说任务可以接，也不再说任务链只有一步。会说明前置任务未知，列出你在那个地方已接的任务和等级，并告诉你怎么装 Questie。
- The privacy page now names one more thing addon 0.4.87 sends: when it last compared your data with the game. The terms now give the steps to delete your account in the app.
- 隐私政策补上了插件 0.4.87 会发送的一项：上次和游戏核对数据的时间。服务条款写明了怎么在客户端里删除账号。

## 0.4.87

- The home page opens larger on a large screen and grows with its window. Its text is shorter, and the red button is no longer cut off.
- 屏幕大，主页打开时就更大，也会跟着窗口放大。文字更短，红色按钮不再被切掉。
- The yellow "!" is gone. Only a real sync problem is shown, with the steps that fix it.
- 去掉了黄色的「!」。真的同步不上才会提示，并告诉你怎么解决。
- On Windows, ForeverLink opens in its own window. Links to websites still open in your browser.
- Windows 版 ForeverLink 会在自己的窗口里打开，网站链接仍在浏览器里打开。
- If ForeverLink is not running, its desktop icon starts it again, even when you turned off its start at sign-in.
- ForeverLink 没在运行时，双击桌面图标就能重新启动。关掉开机启动后也一样。
- Setup shows what an update changes.
- 更新时，安装窗口会写明这次改了什么。
- On Windows, opening ForeverLink again keeps one window.
- 在 Windows 上重复打开 ForeverLink，也只留一个窗口。
- If security software removes ForeverLink right after setup or an update, the setup window says so and tells you where to look.
- 刚安装或更新完，如果安全软件删掉了 ForeverLink，安装窗口会告诉你，并说明去哪里查看。
- The home page has new icons of its own and no longer loads pictures from another website.
- 主页换上了自己的新图标，不再从其他网站加载图片。
- Addon: fewer chat reminders. They name the boss, item or profession, and stay quiet in combat and when you enter a dungeon or raid.
- 插件：聊天提醒更少，会写明首领、装备或专业。战斗中和刚进副本时不提醒。
- Addon: a boss fight keeps its numbers when adds outlive the boss or the next pull starts at once. One hidden value no longer loses the whole pet.
- 插件：首领死后还有小怪，或马上又开打，那场战斗的数据也不会丢。宠物有一项读不到时，其他数据照常保留。
- Addon: outside combat it checks your character, gear, bags, quests and skills again every two minutes, so the AI knows how recent they are.
- 插件：脱离战斗时，每两分钟再核对一次角色、装备、背包、任务和技能，AI 就知道数据有多新。
- Cloud: gold plans use the newest Auctionator price, and one item without a known sale time no longer hides the daily total.
- 云端：赚钱方案会用最新的 Auctionator 价格。有一件货估不出多久卖掉，也照样算出每天能赚多少。

## 0.4.86

- The home page stays calm about short hiccups. The desktop app tries again by itself, and "Sync has stopped" appears only after 15 minutes without success or when the account no longer works.
- 短暂的上传失败或断网，主页不再马上报错，客户端会自己重试。连续 15 分钟没恢复，或账号已失效时，才会显示「同步已停止」。
- The home page no longer says that syncing stopped after you switch to a character with the same first name, while live data goes on.
- 切换到同名角色后，只要实时数据还在同步，主页就不会再误报「同步已停止」。
- The addon finishes reading the gear of a full auction scan. Before, it could start over again and again while the auction house window stayed open. Leave the window open for 5 minutes after the scan.
- 完整扫描拍卖行后，插件能把装备读完了。以前只要窗口开着，它就可能反复从头读。扫描完成后，让窗口再开 5 分钟。
- After `/reload` or logout, the desktop app uploads your saved data within about a minute instead of up to five. A warning about that data leaves the home page within seconds after it.
- 输入 `/reload` 或退出角色后，客户端约一分钟内就会上传存档，以前最多要等五分钟。上传成功后，主页上的相关提示几秒内就会消失。
- The home page no longer asks a mage to summon a pet or open the stable, so the exclamation mark can go away.
- 主页不再让法师去召唤宠物、打开兽栏，感叹号也就不会一直留着。

## 0.4.85

- The home page lists each character once. Characters with the same first name also show their surname.
- 主页上每个角色只列一次。名字相同的角色会带上姓氏，方便区分。
- The home page follows the game by itself. Open it before or after you log in: it changes within seconds, and the browser's refresh button reads everything again.
- 主页会自己跟上游戏状态。先开主页还是先进游戏都行，几秒内就会变；按浏览器的刷新也会重新读取。
- With the game closed, the home page still shows when each character last synced.
- 游戏没开时，主页也会显示每个角色上次同步的时间。
- Characters that share a first name keep their own bags, bank, finished quests, dungeon visits, reputation and gold history from other addons, when those addons save the surname.
- 同名不同姓的角色，也能用上其他插件保存的背包、银行、已完成任务、副本记录、声望和金币流水，前提是那个插件存了姓氏。
- An auction scan is no longer lost when you type `/reload` right after it, also with several characters of the same first name.
- 扫描拍卖行后马上输入 `/reload`，数据不会再丢，有同名角色时也一样。
- After an addon update, `/flk` no longer says that the desktop app is missing. If it could not check yet, it asks you to type `/reload`.
- 更新插件后，`/flk` 不会再误报“未检测到客户端”。还没确认到时，会提示你输入 `/reload`。
- Setup, the home page and the in-game guide now start by saying what the desktop app is for.
- 安装窗口、主页和游戏里的教程，都会先说明客户端是做什么的。
- On a Mac, drag ForeverLink to Applications, then open it there.
- Mac 版改成把 ForeverLink 拖进「应用程序」，再从那里打开。
- The app has a new icon.
- 客户端换了新图标。
- On Windows, the desktop app removes temporary folders that older versions left behind.
- Windows 客户端会清理旧版留下的临时文件夹。

## 0.4.84

- The helper has a home page. Double-click ForeverLink on your desktop to see your characters, when each record last reached the Cloud, the connected AI apps, useful addons and help.
- 客户端有主页了。双击桌面上的 ForeverLink，就能看到你的角色、每类数据上次上传的时间、连接了哪些 AI，还有推荐插件和帮助。
- The home page tells you when a new helper is out. Click Update and follow the setup. It never updates without your click.
- 有新版时主页会提醒。点「更新」再按提示操作就行，不点就不会更新。
- Setup is now a window that says what it installs and what it sends. You can also remove ForeverLink there and choose whether to keep your settings.
- 安装改成了窗口，会写清楚装什么、发送什么。也可以在这里卸载，并选择是否保留设置。
- ForeverLink follows your game and system language. To change it, click the globe once; every window remembers it.
- 默认跟随游戏和系统语言。想换就点一次地球图标，所有窗口都会记住。
- In the game, the guide and settings now look like the game's own windows. `/flk` shows your addon and helper versions.
- 游戏里的教程和设置换成了魔兽自己的窗口样式。输入 `/flk` 可以看到插件和客户端的版本。
- Coming from an older helper: download the installer once and click Update. Your account, AI connections, settings and history stay. If the update fails, the old helper starts again.
- 从旧版升级：下载一次安装程序，点「更新」。账号、AI 连接、设置和历史都会保留。更新失败时，旧版会自动恢复运行。

## 0.4.83

- The addon also reads your key ring, so AI knows which dungeon keys you have without another addon.
- 插件现在也会读钥匙链。不装别的插件，AI 也知道你有哪些副本钥匙。
- After a full scan of a large auction house, the addon keeps asking for items the game has not loaded, for up to five minutes. If some gear still stays unread, AI can say why.
- 在大型拍卖行全扫描后，游戏还没加载的物品，插件会继续请求，最多五分钟。仍有装备没读到时，AI 会说明原因。

## 0.4.82

- If the game hides one buff, ForeverLink keeps reading the others. The updated server shows the readable buffs and warns that others may be hidden. On supported clients, only your own buff changes trigger the addon.
- While the Auctions tab loads, ForeverLink records sales immediately. After two seconds or when you close the window, it adds the listings it saw and keeps earlier ones until a complete read.
- When another addon provides prices through Auctionator’s API, ForeverLink only uses prices confirmed for the auction house you visited. Regional estimates no longer count as local quotes.
- `/flk sync` now also sends vendor lists and bag slots again. The first login removes crafter names that addons before 0.4.80 kept in links in your local saved file. They were never uploaded.

## Cloud, January 1, 2027

- Ask how much rested XP each of your characters has. One answer now lists every character’s level, progress and rested XP, with the time it was last read.
- 想知道哪个角色攒了休息经验，问一次就行。回答会列出每个角色的等级、升级进度和休息经验，并注明读取时间。
- The action bar check now lists every spell on your bars with its slot and rank, and says which ones it could not check.
- 检查动作条时，会列出每个技能的位置和等级，也会说明哪些没法核对。
- Pet training answers now say that training points are not gold, and that ForeverLink can’t read what the pet trainer charges.
- The privacy page now names the login times that the next desktop app sends and the image server that item and class pictures come from.

## Cloud, December 31, 2026

- A question about your gear now also names the gear sets you saved in the game and says which one you wear.
- 问装备时，AI 也会说出你在游戏里保存的套装，以及现在穿的是哪一套。

## Cloud, December 30, 2026

- Larger auction batches now deduct returned units from repeat sales at each possible house and allow one missing daily low in the last 14 days.
- Daily gold covers only the listed batches. Auction flips now explain what limited their size, compare recent auction cash flow separately and show how long each lot may take to sell.
- Auction flips now combine crafts and trades across both houses, show where to buy materials and compare profit at the 14-day low, usual price and current price. Bets that lose at the low stay outside the totals.
- Auction flips now show slower trades separately, including relisting costs, gold tied up and estimated days to sell.
- Ask what to buy and resell at the same auction house and how much you could earn per day if everything sells at the prices shown.
- If Auctionator saw a price after your last full scan, the price answer now uses it and still shows the scan. Crafting advice names the newer price next to the older one. Quantities still come from a full scan.
- A leveling plan with a green recipe now stops where the recipe turns grey. If that point is unknown, it plans five points at a time and shows what the public guide does next.
- Ask which dungeons your Legacy challenges still need. The full list of challenges now has an answer of its own, so it no longer gets cut.
- One unreadable listing in Blizzard’s auction data no longer stops a whole auction house from updating.
- Level, XP, quests, skills, reputation and talents now say when they were last confirmed. Before, a level that had not changed for half an hour could look out of date.
- Without Journalator, the income answer now lists the auction purchases and sales ForeverLink read from your mail, with the exact prices.
- If the network drops while an AI app renews its sign-in, the app now has 60 seconds instead of 10 to try again before you must sign in again.
- AI 应用续期登录时如果断网，现在有 60 秒可以重试，以前只有 10 秒，超时就要重新登录。
- 等级、经验、任务、技能、声望和天赋没变化时，现在会注明刚确认过，不再被当成旧数据。没装 Journalator，也能查到邮件里记录的拍卖买入价和卖出收入。
- 问「传承挑战还差哪些地下城」，现在会给出完整清单，不再被截断。冲专业时，绿色配方只算到变灰为止。拍卖价格优先用更新的那一次。

## Cloud, December 29, 2026

- Ask “How did that dungeon go?” or “What did I do this week?”. The answer covers bosses, deaths, loot and gold, and compares only runs that match. It works without a dungeon timer addon. For two days after the weekly reset, it starts with the week that just ended.
- 可以直接问「这次副本打得怎么样」和「我这周干了什么」。会讲打了哪些首领、死了几次、捡到什么、金币从哪来，只和同样的副本比较。不用另装副本计时插件。每周重置后的头两天，会先讲刚结束的那一周。
- Farming income now counts only what you looted. Items from the mailbox, purchases and crafting no longer add to it.
- Checking several sold auctions at once keeps their separate sale times when chat or mail shows them. A quick rush of buyers won’t set your daily pace. If only the visit time is known, separate lots count for less and don’t prove sales on different days.
- A letter dated at the sale or days later can now match the same sold stack. If several stacks fit, the answer flags the uncertainty and counts each letter once.
- Crafting plans round the deposit for the whole lot and leave room for separate fees when the game may split it. For items you own, see how much more you could get than at a vendor, how many to list first and the deposit you could lose.
- Each death recap sums the hits recorded in the last five seconds, shows their share of your maximum health when known, and points out repeated hits, the killing blow and overkill. It can’t tell what healing you received or which defenses were available.
- Below level 60, if every quest shows zero XP, the answer now says the XP is unknown. You can still see the other rewards.
- If the Windows helper stays offline, your AI app now also tells you how to repair an install that was once run as administrator.
- Those steps now say what to do when Windows asks for a password instead. The network test ends with turning your VPN, proxy or accelerator back on.
- TradeSkillMaster reference prices no longer count as outdated for a few hours each day while the next file is due.

## Cloud, December 28, 2026

- A long crafting plan now lists every batch it has room for in short and still says what limits it. The lower end of the profit range uses the recent price.
- Selling a stack minutes after you checked the auction house won’t make the plan treat that as your usual pace. Mail alone can still help estimate sales, including part of a stack.
- Every batch now shows what you could lose if nothing sells. One sale alone can’t justify risking most of your gold. If only a few items are listed, check the lowest price before buying materials.
- 就算刚查看拍卖行就卖掉一组，也不会按这几分钟的速度建议你大量补货。只有邮件或只卖掉一部分，也能估算销量。每批都会告诉你一件都没卖掉可能亏多少。不会因为一笔成交就让你冒险押上大半金币。在售很少时，买料前先核对最低价。
- Opening the mailbox late or reading the game in Chinese should no longer count the same sale twice.
- Later pages and recipe lookups check the same prices for parts and crafting stations. If your stock is nearly enough, the plan skips a batch that would leave you with too many extras.

- Before suggesting a test batch, the plan checks how much gold you could lose, what you could get back, your repair bill and what you still have for sale. A bigger purse alone won’t make it tell you to craft more.
- Recent sales count more. When a stack keeps coming back, the plan allows for the chance that it was the same stack each time. Each lost deposit still counts.
- Your craft list now shows whole batches, where to sell, the price per item, what comes from your bags, the deposit and what you could earn if it sells. If one recipe costs too much, the plan checks alternatives. It tells you when to sell stock first and leaves only the remaining gold for flips. No addon or helper update needed.
- Sales seen in your Auctions tab stop counting as unsold stock. Your shopping list and profit estimate now use the same prices, even when a newer auction update arrives.
- Crafting advice now shows how much gold you have, what to buy, how much to make and where to sell it. The total depends on your sales, returns, supplies, unsold stock and available gold. If you already have enough, sell that first.
- Compare foods and elixirs that give the same bonus. The plan picks one for the same buyers. Unit costs include expected extra servings and the share of a placed crafting station.
- A crowded auction house now reduces the suggested batch even after good sales. Returned auctions still count when the mailbox leaves their house unclear.
- Past sales without a recorded auction house now count. The fee in the sale mail shows whether the faction house (5%) or the neutral house (15%) sold the item. No addon update needed.
- Dishes cooked together share the cost of one Forge.
- Expected sales now use a whole day of auction house records. Before, a few quiet hours could hide an item that sells every day.
- A sale you saw in your Auctions tab now counts as a sale, even when its mail was never read. Each sale counts once.
- A test craft now counts your own materials as part of the risk, and the plan names what it takes from your bags and bank.
- Asking about one recipe or one profession now prices the materials of its parts too, so the cost matches the full list.

- Your GearScore, computed from the items you wear with the formula TacoTip uses. No addon update needed.
- A class without a pet is no longer asked to summon one.
- Characters below 60: today’s plan and talent answers now name the city buffs worth picking up, and the food and elixirs that your own auction house sells for at most 5% of the character’s gold.
- A computer that answers slowly is given more time after its first late answer, so the next question gets current data. A question right after a reconnect no longer gives up early.
- No data at all after the install: the answer now has steps that show whether the network blocks ForeverLink.

## Cloud, December 27, 2026

- Google Antigravity can sign in.
- When an AI app is not connected, the answer says so and gives the next step.
- `economy` → `history` lists the price of an item at every full auction scan of the last seven days.
- Skyborne characters see the quests of their faction.

## 0.4.81

- Setup on Windows: installing with Run as administrator works. Before, the helper could stay closed with a blank desktop icon, or setup stopped with a `PermissionError`. If this happened to you, run the new ForeverLinkSetup.exe as administrator once and it repairs the old install.
- Addon: auctions that come back by mail are recognized by more auction house senders.

## 0.4.80

- The addon’s saved file now begins with a note that it is not live data. An AI app that opens the file because it is not connected can then tell you so.
- `/flk sync` sends every record again, so one that got lost can still arrive.
- The addon no longer saves who crafted an item.
- The level-up suggestion also asks your AI about city buffs and cheap elixirs and food.
- Helper: it answers an AI question with current data while an upload hangs. Before, such a question could wait too long and get older data.
- Helper: new items in your bags no longer upload the same auction scan again.
- Helper: after a network error it reads the system proxy settings again, however long it has been running.
- Helper: when a network lets small requests through but blocks uploads, the third upload uses the other ForeverLink address.

## 0.4.79

- Helper: when a network cuts the main ForeverLink address, a helper that is already set up uses the other address of the same Cloud.
- Helper on Windows: it starts again after it ends for any reason. A locked file, a missing drive or a damaged history file no longer stops it.
- Setup on Windows: it asks the running helper to end, then uses the Windows Restart Manager if it doesn't.
- Addon: reading the stats of scanned auction gear continues after a `/reload` or logout.
- Addon: it reports whether the game's damage meter is available and switched on, so an answer can name the exact reason when fight data is missing.
- Every Windows helper is scanned with Microsoft Defender before release. The installer is not digitally signed, so Windows may still warn.

## 0.4.78

- Addon: less work in any one frame. After looting, bags, gold and quests are read in separate frames.
- Addon: `/flk perf` shows in chat which step of ForeverLink, or which other addon, had the slowest frames. Nothing is sent.

## 0.4.77

- Addon: quieter while nothing new happens. A buff that only counts down is not sent again, and equipment tooltips are read again only after your gear changes.
- Addon: work after a loading screen is spread over several frames.
- Helper: it no longer rewrites the whole auction history with every new log line.

## 0.4.76

- Addon: it records ordinary fights from the game's damage meter, not only bosses, and never names another player's pet as the target.
- Addon: it reads what each recipe requires, such as a workbench or an oven.
- Addon: it reads the gear of a large auction house in seconds.
- Helper: a first connection works on networks that cut the main ForeverLink address.

## 0.4.75

- Addon: it suggests a question in chat at more moments, such as a new wipe, a quest reward choice, full bags, a new level or a new week. You can turn suggestions off under Options → AddOns → ForeverLink.
- Addon: it counts how often each kind of suggestion is shown and opened. Your question is never sent. Turning suggestions off ends the count.

## 0.4.74

- Addon: gear stats from an auction scan arrive even when another addon finishes the scan first.
- Addon: the reminder about missing enchants comes before the raid, in a city or an inn, instead of inside it.
- Addon: the list of learned pet abilities stays when the Beast Training window opens empty.

## 0.4.73

- Setup on Windows: it replaces a running helper by itself. Before, an update could stop with a `PermissionError`.
- Helper: it follows you to another character at login instead of waiting for a save.

## Repository layout update

- Companion scripts moved to `companion/`, JavaScript entry points to `server/`, and example configs to `examples/`. The root Windows launcher and npm commands still work.
- Existing installs keep their root config, state and upload receipts. Reinstall startup with `python3 companion/launch_agent.py --install` (use `python` on Windows), retaining any previous `--local` and `--config` arguments. Update any MCP client command that points to the old root script. See the [migration guide](MIGRATION.md#update-an-existing-checkout-after-the-directory-reorganization) for the Wrangler path and verification steps.
