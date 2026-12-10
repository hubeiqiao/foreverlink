# 在 ChatGPT 中设置 ForeverLink

[English](CHATGPT.md) | 简体中文

请使用允许添加自定义 MCP 服务器的 ChatGPT 套餐或工作区，在网页版操作。使用 ForeverLink Cloud 无需安装 Node.js 或 Python。

## ForeverLink Cloud（最简单）

ForeverLink Cloud 由 ForeverLink 作者运营，你的角色数据存在作者的 Cloudflare 服务器上，不在你自己的账号里，所以无需 Cloudflare 账号。[隐私说明](https://wowforeverlink.com/zh/privacy)

1. 到 [wowforeverlink.com/zh](https://wowforeverlink.com/zh) 下载助手。Windows 下载并双击 [ForeverLinkSetup.exe](https://wowforeverlink.com/download/windows)。Mac 在「终端」粘贴 `curl -fsSL https://wowforeverlink.com/mac | bash` 并按回车。
2. 登录游戏并输入 `/reload`。在安装后打开的「ForeverLink 配对」页核对角色，点 **批准并关联此浏览器**，再点 **确认关联**。如果 ChatGPT 在另一个网页浏览器里，请在确认前点 **AI 在另一个浏览器的网页里？复制链接**，到那个浏览器打开链接并确认。关闭配对页后，双击桌面上的 **ForeverLink Pairing** 快捷方式可重新打开。
3. 用 `https://mcp.wowforeverlink.com/mcp` [添加自定义连接器](#把-foreverlink-添加到-chatgpt)，在 ForeverLink 授权页点 **允许读取**。
4. 新开对话，[检查连接](#检查连接)。

之前用 `https://foreverlink-cloud.hubeiqiao.workers.dev/mcp` 添加的连接器可以继续使用，它们的授权页面仍在那个域名上。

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

登录角色后执行 `/reload`。准备好向自己的 Worker 发送数据后，运行 `python3 companion/companion.py --once`。首次上传成功后，运行 `python3 companion/launch_agent.py --install`。用部署命令打印的地址，按下面的步骤添加连接器。

如果 ChatGPT 报的回调地址不是 `https://chatgpt.com/connector_platform_oauth_redirect`，就在 `wrangler.toml` 里把 `CHATGPT_REDIRECT_URI` 改成它报的那个地址，然后重新运行 `npm run deploy -- --self-host`。

## 把 ForeverLink 添加到 ChatGPT

1. 在 ChatGPT 网页版打开 **Plugins** 或 **Apps**。[ChatGPT 插件](https://chatgpt.com/plugins)
2. 点 **Add** → **Add custom MCP server**。
3. 按下表填写：

   | 字段 | 填写内容 |
   | --- | --- |
   | Icon | [`docs/assets/chatgpt-icon.png`](assets/chatgpt-icon.png)（256 px，小于 10 KB） |
   | Name | `ForeverLink` |
   | Description | `Read-only access to your WoW Forever character: quests, gear, raid readiness, auctions, crafting profit and gold.` |
   | Connection | 选 **Server URL**，填上面的托管或自托管 `/mcp` 地址 |
   | Authentication | 选 **OAuth**（高级 OAuth 设置不用改，Worker 支持动态客户端注册） |

4. 看完风险提示，勾选 **I understand and want to continue**，然后创建。
5. 打开刚创建的连接器，检查工具列表。如果出现 **Install** 就点击它，然后选择 **Connect**。
6. 使用 ForeverLink Cloud 时，确认授权页面的域名是 `mcp.wowforeverlink.com`，核对角色，再点 **允许读取**。如果当前浏览器还未关联，请从桌面打开 **ForeverLink Pairing** 快捷方式，按上面的步骤完成关联。使用自托管 Worker 时，确认域名是你自己的 `workers.dev` 地址，把私有 `forever.config.json` 里的 `owner_token` 填入 **Owner access key**，然后点 **Allow**。

## 检查连接

新开一个对话，输入 `@ForeverLink` 并从列表里选中，然后问：

> 你能看到我角色的哪些数据来源？

确认 ChatGPT 调用了 `character` 的 `sources` 视图，并显示插件实时数据的近期时间戳。如果它说数据离线，检查 助手有没有在运行，以及上次 `/reload` 之后游戏有没有写入新数据。

## 开始提问

每次对话都以 `@ForeverLink` 开头，ChatGPT 才会去调用工具，而不是凭记忆瞎猜。可以用中文问，[中文示例](EXAMPLES.zh-CN.md)里有真实的回答，比如：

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
- **Uninstall** 会断开 ChatGPT。要删除托管数据，按[支持页面](https://mcp.wowforeverlink.com/zh/support)运行 Windows 或 macOS 命令。如果从源码安装，运行 `python3 companion/companion.py --delete-cloud-account`。要删除自托管数据，在 Cloudflare 删除 Worker、Durable Object 和 OAuth KV 命名空间。见[常见问题](../README.zh-CN.md#常见问题)。
