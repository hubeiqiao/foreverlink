# 在 ChatGPT 中设置 ForeverLink

[English](CHATGPT.md) | 简体中文

ChatGPT 通过你自己 Cloudflare 账号里的 Worker 访问 ForeverLink。电脑上的 companion 把角色数据上传到这个 Worker，ChatGPT 再通过 OAuth 读取。数据不经过任何共享服务器。

准备工作：

- 可以添加自定义 MCP 服务器（自定义插件）的 ChatGPT 套餐，在网页版 chatgpt.com 上操作；
- 一个免费的 Cloudflare 账号；
- Node.js 22.12+ 和 Python 3.10+；
- 在魔兽世界 Forever 里装好 ForeverLink 插件（见[快速开始](../README.md#quick-start)第 1–3 步）。

下面的按钮名称按 ChatGPT 英文界面写。界面是中文的话，按位置找对应的按钮就行。

## 1. 部署 Worker

在 ForeverLink 目录下运行：

```sh
npm ci
npm run deploy
```

在弹出的浏览器窗口里登录 Cloudflare。如果 Cloudflare 提示需要子域名，先到 **Workers & Pages** 里开通 `workers.dev` 子域名。命令会部署一个名为 `foreverlink` 的 Worker，并打印出 MCP 地址：

```
https://foreverlink.<你的子域名>.workers.dev/mcp
```

命令还会把 `write_token` 和 `owner_token` 写进你本地的 `forever.config.json`。这两个值不要发到聊天里，不要截图，也不要提交到 Git。名下有多个 Cloudflare 账号的话，在命令后面加 `-- --account-id <id>`。

## 2. 启动 companion

```sh
python3 companion/companion.py
```

登录角色后执行一次 `/reload`，companion 几秒内就会上传数据。想让它常驻后台，运行 `python3 companion/launch_agent.py --install`。

## 3. 把 ForeverLink 添加到 ChatGPT

1. 打开 [chatgpt.com/plugins](https://chatgpt.com/plugins)。
2. 点 **Add** → **Add custom MCP server**。
3. 按下表填写：

   | 字段 | 填写内容 |
   | --- | --- |
   | Icon | [`docs/assets/chatgpt-icon.png`](assets/chatgpt-icon.png)（256 px，小于 10 KB） |
   | Name | `ForeverLink` |
   | Description | `Read-only access to your WoW Forever character: quests, gear, raid readiness, auctions, crafting profit and gold.` |
   | Connection | 选 **Server URL**，填第 1 步得到的 `/mcp` 地址 |
   | Authentication | 选 **OAuth**（高级 OAuth 设置不用改，Worker 支持动态客户端注册） |

4. 看完风险提示，勾选 **I understand and want to continue**，然后创建。
5. ChatGPT 会打开你的 Worker 页面 **Connect ChatGPT to ForeverLink**。先确认地址栏是你自己的 `workers.dev` 域名，再把 `forever.config.json` 里的 `owner_token` 粘贴到 **Owner access key**，点 **Allow**。

如果 ChatGPT 报的回调地址不是 `https://chatgpt.com/connector_platform_oauth_redirect`，就在 `wrangler.toml` 里把 `CHATGPT_REDIRECT_URI` 改成它报的那个地址，然后重新运行 `npm run deploy`。

## 4. 检查连接

新开一个对话，输入 `@ForeverLink` 并从列表里选中，然后问：

> 你能看到我角色的哪些数据来源？

ChatGPT 应该会调用 `character` → `sources`，列出你的角色、插件数据和找到的存档文件，每一项都带时间。如果它说数据离线，检查 companion 有没有在运行，以及上次 `/reload` 之后游戏有没有写入新数据。

## 5. 开始提问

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
- 更新并重新部署 Worker 后，点 **Refresh tools** 加载新工具。
- **Uninstall** 会断开 ChatGPT。要连远端数据一起删掉，在 Cloudflare 里删除这个 Worker、它的 Durable Object 和 OAuth KV 命名空间（见[常见问题](../README.md#faq)）。
