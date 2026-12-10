// Chinese translation of the ForeverLink Cloud privacy policy (cloud/privacy.html). Keep the two in step.
import {page, content, CLOUD} from './pages.mjs'

const body = `<main class="doc">
  <h1>ForeverLink Cloud 隐私政策</h1>
  <p>生效日期：2026 年 12 月 10 日。本页为<a href="${CLOUD}/privacy" hreflang="en" lang="en">英文版</a>的中文翻译，两者不一致时以英文版为准。</p>
  <p>ForeverLink Cloud 由加拿大公司 Just Joe Technologies Inc.（下称「我们」）运营。本政策适用于 <code>mcp.wowforeverlink.com</code> 上的托管服务。</p>
  <h2>自托管与本地模式</h2>
  <p>不使用本服务也可以运行 ForeverLink。如果你把它部署到自己的 Cloudflare 账号，角色数据存储在你自己的账号里、由你控制，适用 Cloudflare 对你账号的条款，我们收不到任何数据。本地模式下，ForeverLink 在你的电脑上为桌面版 AI 助手运行，不会向我们上传任何内容。无论哪种方式，你连接的 AI 助手都会收到它请求的工具结果，并按它自己的隐私政策处理。</p>
  <h2>我们收到什么</h2>
  <p>ForeverLink 伴侣程序会发送你所选 WoW Forever 角色的规范化记录，包括装备、物品、任务、专业技能、拍卖行观察和游戏活动汇总，也可能发送插件查询目录和你配置的目标。上传前，它会在你的电脑上过滤掉无关角色的数据、原始日志、玩家 GUID、宏文字、交易对象名字和邮件发件人。</p>
  <p>我们保存一个随机账号 ID、经过哈希处理的凭据、配对和授权状态、已关联的浏览器、上传时间和用量计数。当你关联浏览器（通过伴侣程序，或用配对码连接）时，我们会在本站设置一个 Cookie。它包含你的账号 ID、一个随机关联 ID 和签名，只用于让这个浏览器在你点「允许」后把 AI 助手连接到你的账号。它有效 180 天，或到你取消关联浏览器或删除账号为止。我们不使用其他 Cookie。我们使用 IP 地址的短期加密哈希来限制请求频率。创建账号不需要邮箱、密码或暴雪账号登录。</p>
  <p>如果你把角色关联到官方 WoW Forever 英雄榜，我们会保存角色名、地区和其公开英雄榜页面的摘要（等级、职业、公会、身上装备、天赋、属性和专业技能）。我们只在你提问时读取该页面，且最多每 30 分钟一次。</p>
  <p>你也可以只用英雄榜角色连接，不装插件或伴侣程序。这种账号保存角色名和地区、英雄榜摘要、授权状态和用量计数。在登录页查找但没有确认的角色会在十分钟后删除。</p>
  <h2>我们如何使用</h2>
  <p>这些数据只用于回答你所连接的 AI 助手的只读请求、保障服务安全和限额，以及按时删除账号。我们不将其用于广告或用户画像。</p>
  <h2>谁会收到你的数据</h2>
  <p>Cloudflare, Inc. 作为我们的数据处理方托管本服务，其 Workers 和 Durable Objects 处理并存储数据，处理地点可能在加拿大境外。当你连接 ChatGPT、Claude 或其他 AI 助手并使用 ForeverLink 时，该服务商会收到它请求的工具结果，其副本适用它自己的隐私政策。我们不出售你的数据，也不为广告目的共享。法律要求时，我们可能披露数据。</p>
  <p>本服务每天下载一次 TradeSkillMaster 公开的区域价格文件，下载时不发送任何账号或角色数据。</p>
  <h2>保存与删除</h2>
  <p>账号有效期间，我们保存最新上传的文档和有限的活动历史。新账号如果七天内没有同时完成上传和配对，会被删除。之后，账号在最后一次成功上传 90 天后删除。用英雄榜角色创建的账号，如果连接始终未完成，七天后删除；否则在 90 天内没有成功上传或工具调用时删除。</p>
  <p>想提前删除托管账号，运行 <code>python companion/companion.py --delete-cloud-account</code>；只用英雄榜的账号，请发邮件到 <a href="mailto:support@joespeaking.com">support@joespeaking.com</a>。删除会清除托管记录并终止已连接的访问。你电脑上的文件，以及已经发给 AI 助手的副本，分别留在你和该服务商那里。Cloudflare 的数据库恢复窗口可能将已删除的数据保留最多 30 天。</p>
  <p>想只断开某一个 AI 助手而不删除账号，在该助手里断开 ForeverLink 即可。伴侣程序的配对码 30 分钟后失效，最多连接六个助手。OAuth 客户端注册不包含玩家数据；未使用的注册 30 天后失效，每次成功换取令牌会续期一年。</p>
  <h2>安全</h2>
  <p>上传令牌、访问令牌和配对码只以哈希形式存储。AI 助手只获得对一个账号的只读访问。任何存储或传输方式都不是绝对安全的。</p>
  <h2>儿童</h2>
  <p>ForeverLink Cloud 不面向 13 岁以下儿童，我们不会有意收集他们的个人信息。如果你认为有儿童使用了本服务，请联系我们，我们会删除该账号。</p>
  <h2>变更与联系</h2>
  <p>政策变更会发布在本页并更新生效日期。ForeverLink 是非官方玩家项目，与暴雪娱乐无关，也未获其认可。隐私问题、访问或删除请求，请发邮件到 <a href="mailto:support@joespeaking.com">support@joespeaking.com</a>。</p>
</main>`

export const privacyZh = () => page({...content.zh, title: 'ForeverLink Cloud 隐私政策', other: {path: CLOUD + '/privacy', label: 'EN', lang: 'en'}}, body, {path: '/zh/privacy', alternates: false})
