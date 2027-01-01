# 在 ChatGPT 中设置 ForeverLink

[English](CHATGPT.md) | 简体中文

ForeverLink 已上架 ChatGPT 插件目录。插件能否使用取决于你的 ChatGPT 套餐、工作区和地区。使用 ForeverLink Cloud 无需安装 Node.js 或 Python。

**为什么要装客户端？** ForeverLink 把你的角色数据传给 ChatGPT，它就能按你的装备、背包和任务来回答。魔兽插件自己不能上网，所以要在玩游戏的电脑上装客户端。随时可以打开它，看看你的角色、数据上次更新的时间，还有连接了哪些 AI。

## ForeverLink Cloud（最简单）

ForeverLink Cloud 由 ForeverLink 作者运营，你的角色数据存在作者的 Cloudflare 服务器上，不在你自己的账号里，所以无需 Cloudflare 账号。[隐私说明](https://wowforeverlink.com/zh/privacy)

1. 到 [wowforeverlink.com/zh](https://wowforeverlink.com/zh) 下载 ForeverLink 客户端。Windows 下载并双击 [ForeverLinkSetup.exe](https://wowforeverlink.com/download/windows)。Mac 从 [Mac 下载页](https://wowforeverlink.com/zh/download/mac/start)下载，把 **ForeverLink** 拖进 **应用程序**，再从那里打开。
2. 如果安装时魔兽世界开着，请完全退出并重开。登录你想问的角色，在弹出的 ForeverLink 教程里点 **客户端已装好，读取我的角色**。没弹出教程？按回车，输入 `/reload`，再按回车。
3. [把 ForeverLink 添加到 ChatGPT](#把-foreverlink-添加到-chatgpt)，点 **Connect**。
4. 会先后打开两个页面。在第一个页面点 **在这台电脑上批准**，在第二个页面核对角色和魔兽账号，点 **允许并连接**，会自动回到 ChatGPT。
5. 新开对话，[检查连接](#检查连接)。

如果批准没成功，或 AI 在另一台设备上，请在玩魔兽的电脑上双击桌面上的 **ForeverLink**（旧版叫 **ForeverLink Pairing**）。如果看到**连接其他 AI**，先点它，再点 **获取配对码**。复制配对码，然后回到浏览器里的 ForeverLink 页面粘贴，点 **继续**，核对角色后点 **允许读取**。

之前用 `https://foreverlink-cloud.hubeiqiao.workers.dev/mcp` 添加的连接器可以继续使用，它们的授权页面仍在那个域名上。

**工作原理和自己部署。** 插件记录的内容会由游戏写进你电脑上的文件，开源的客户端读取这些文件，把 AI 需要的部分交过去。不一定要用 ForeverLink Cloud：可以全部部署在[你自己的 Cloudflare 账号](../README.zh-CN.md#自托管-cloudflare-设置)里（免费版就够），或者[只在自己电脑上运行](../README.zh-CN.md#本地客户端设置)。

## 自托管 Cloudflare

用免费的 Cloudflare 账号部署 Worker，把数据存储在自己的 Worker 里。先按[源码快速开始](../README.zh-CN.md#快速开始)安装 Node.js、Python 和插件。

在 ForeverLink 目录下运行：

```sh
npm ci
npm run deploy -- --self-host
```

在弹出的浏览器窗口里登录 Cloudflare。如果 Cloudflare 提示需要子域名，先到 **Workers & Pages** 里开通 `workers.dev` 子域名。命令会部署一个名为 `foreverlink` 的 Worker，并打印出 MCP 地址：

```
https://foreverlink.<你的子域名>.workers.dev/mcp
```

命令还会把 `write_token` 和 `owner_token` 写进你本地的 `forever.config.json`。这两个值不要发到聊天里，不要截图，也不要提交到 Git。名下有多个 Cloudflare 账号的话，在命令后面加 `-- --account-id <id>`。

登录角色后执行 `/reload`。准备好向自己的 Worker 发送数据后，运行 `python3 companion/companion.py --once`。首次上传成功后，运行 `python3 companion/launch_agent.py --install`。用部署命令打印的地址，按下面「自定义 MCP 服务器」的方式添加连接器；插件包只连接 ForeverLink Cloud。

如果 ChatGPT 报的回调地址不是 `https://chatgpt.com/connector_platform_oauth_redirect`，就在 `wrangler.toml` 里把 `CHATGPT_REDIRECT_URI` 改成它报的那个地址，然后重新运行 `npm run deploy -- --self-host`。

## 把 ForeverLink 添加到 ChatGPT

1. 打开 ChatGPT 插件目录里的 [ForeverLink 插件页](https://chatgpt.com/plugins/plugin_asdk_app_6b19c25d84688191a7457cb7cdf257aa)，点 **Connect**。
2. 确认授权页面的域名是 `mcp.wowforeverlink.com`，按[托管版授权步骤](#foreverlink-cloud最简单)完成连接。

之前自己添加过自定义服务器，或上传过 ZIP？都可以继续用，不用改。插件页版本还自带卖货、配装、战斗复盘和团本准备等技能（skills），自定义服务器没有这些。

想从自定义服务器换过来，请先在插件页连接，确认能正常回答，再删掉旧的，避免 ChatGPT 里出现两个 ForeverLink。

### 自托管 Worker 或演示服务器

插件目录里的 ForeverLink 连接的是 ForeverLink Cloud。连接自己的 Worker 或演示服务器时，改为添加自定义服务器：

1. 在 [ChatGPT 插件](https://chatgpt.com/plugins)页点 **Add** → **Add custom MCP server**。你的账号或工作区必须允许自定义 MCP 服务器。
2. 填写名称，粘贴服务器地址，认证选 **OAuth**（演示服务器不需要认证）。高级 OAuth 设置保留默认值。
3. 点 **Create**。如果出现 **Install** 就点击它，再点 **Connect**。

如果使用自托管 Worker，第 2 步填写部署命令打印的 `/mcp` 地址。在授权页核对自己的 `workers.dev` 域名，把 `forever.config.json` 里的 `owner_token` 填入 **Owner access key**，再点 **Allow**。

## 检查连接

新开一个对话，输入 `@` 并选择 ForeverLink，然后问：

> 你能看到我角色的哪些数据来源？

确认 ChatGPT 调用了 `character` 的 `sources` 视图，并显示插件实时数据的近期时间戳。如果它说数据离线，检查 ForeverLink 客户端有没有在运行，以及上次 `/reload` 之后游戏有没有写入新数据。

## 开始提问

每次新开对话时，先选中你的连接器，ChatGPT 就能调用它的工具。可以用中文问，[中文示例](EXAMPLES.zh-CN.md)里有真实的回答，比如：

- *现在有哪些任务可以交？接下来该做什么？*
- *我准备好打奥妮克希亚的巢穴了吗？进团前还要处理什么？*
- *现在做什么东西卖了能赚钱？*
- *我的拍卖情况怎么样？要不要重新上架或者压价？*

几个建议：

- **用推理模型。** 示例都是开着深度思考录的。一个回答会同时用到好几个工具，大约要 30–100 秒。
- **问之前先刷新数据。** 价格取决于你上次扫拍卖行的时间，背包和银行要打开过才会更新。每个回答都会写明各项数据的观测时间。
- **设定目标。** 把 `examples/goals.example.json` 复制成 `goals.json`，ChatGPT 就知道你的金币目标和开团日期。
- **工具权限。** ForeverLink 的工具全部只读，打开 ChatGPT 的 **Allow low-risk tools** 后就不用每次确认。

## 改名、刷新或移除

在 ChatGPT 里打开 **Settings** → **Plugins** → **ForeverLink**：

- **App name** 和 **App description** 决定 `@` 列表里显示的名字和描述。
- 点 **Refresh tools**，从连接器重新加载工具。
- **Uninstall** 会断开 ChatGPT。要删除托管数据，在电脑上打开 **ForeverLink**，选 **帮助 → 删除云端账号**。没有这个按钮的话，先更新 ForeverLink。如果从源码安装，运行 `python3 companion/companion.py --delete-cloud-account`。要删除自托管数据，在 Cloudflare 删除 Worker、Durable Object 和 OAuth KV 命名空间。见[常见问题](../README.zh-CN.md#常见问题)。
